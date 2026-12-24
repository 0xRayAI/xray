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

// --- JSX-aware scanning helpers (Overlay 2 JSX gate, Overlay 3 banner slot) ---
const REGEX_PREFIX_CHARS = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^']);
const REGEX_PREFIX_WORDS = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'yield', 'await']);

// Index after the string/template literal that starts at i.
function skipString(src, i) {
  const q = src[i];
  i++;
  while (i < src.length) {
    if (src[i] === '\\') { i += 2; continue; }
    if (src[i] === q) return i + 1;
    if (q === "'" || q === '"') { if (src[i] === '\n') return i; }
    i++;
  }
  return i;
}

function regexAllowed(src, i) {
  let j = i - 1;
  while (j >= 0 && /\s/.test(src[j])) j--;
  if (j < 0) return true;
  const c = src[j];
  if (REGEX_PREFIX_CHARS.has(c)) return true;
  if (/[A-Za-z_$]/.test(c)) {
    let k = j;
    while (k >= 0 && /[A-Za-z0-9_$]/.test(src[k])) k--;
    return REGEX_PREFIX_WORDS.has(src.slice(k + 1, j + 1));
  }
  return false;
}

function skipRegex(src, i) {
  i++;
  let cls = false;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') { i += 2; continue; }
    if (c === '\n') return i;
    if (c === '[') cls = true;
    else if (c === ']') cls = false;
    else if (c === '/' && !cls) { i++; while (i < src.length && /[a-z]/.test(src[i])) i++; return i; }
    i++;
  }
  return i;
}

// If src[i] === '<', decide whether a JSX element or fragment starts here and return its tag
// name ('' for a fragment); otherwise return null (comparison or generic type argument).
function jsxTagAt(src, i) {
  const rest = src.slice(i + 1);
  const m = rest.match(/^([A-Za-z][A-Za-z0-9_.:-]*)/) ?? (rest.startsWith('>') ? ['', ''] : null);
  if (!m) return null;
  const name = m[1];
  let j = i - 1;
  while (j >= 0 && /\s/.test(src[j])) j--;
  if (j < 0) return { name, newline: true };
  const c = src[j];
  const newline = src.slice(j + 1, i).includes('\n');
  if (c === '>' && src[j - 1] !== '=') return null; // '>' ends '=>', which can precede JSX
  // ')' and ']' end an expression, so a following '<' is a comparison.
  if (c === ')' || c === ']') return null;
  if (/['"\x60]/.test(c)) return null;
  if (c === '.') return null;
  if (/[A-Za-z0-9_$]/.test(c)) {
    // An identifier before '<' is a comparison or generic, unless it is a keyword such as
    // return, case, throw, yield, or await, which can be followed by JSX.
    let k = j;
    while (k >= 0 && /[A-Za-z0-9_$]/.test(src[k])) k--;
    const word = src.slice(k + 1, j + 1);
    if (!REGEX_PREFIX_WORDS.has(word)) return null;
  } else if (/[a-z]/.test(name[0] ?? 'a') || name === '') {
    if (!(REGEX_PREFIX_CHARS.has(c) || c === '(')) return null;
  }
  if (/[a-z]/.test(name[0] ?? 'a') || name === '') return { name, newline };
  // Capitalized component: <Foo ...>, <Foo>, <Foo/>. Reject generic calls like identity<T>(x) and Foo<T>.
  const after = src.slice(i + 1 + name.length);
  if (/^\s*(\/?>|\s)/.test(after)) return { name, newline };
  const close = after.search(/>/);
  if (close >= 0 && /^\s*\(/.test(after.slice(close + 1))) return null;
  return { name, newline };
}

// src[start] === '<' of an opening JSX tag. Returns tag info and position after the tag.
function readOpenTag(src, start, name) {
  let i = start + 1 + name.length;
  while (i < src.length) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '\x60') { i = skipString(src, i); continue; }
    if (c === '{') { i = matchBrace(src, i); continue; }
    if (c === '>') return { end: i + 1, selfClosing: src[i - 1] === '/' };
    i++;
  }
  return { end: src.length, selfClosing: true };
}

// src[i] is the start of a JSX element. Returns the index after the element.
function skipJsxElement(src, i) {
  const tag = jsxTagAt(src, i) ?? { name: '' };
  const open = readOpenTag(src, i, tag.name);
  if (open.selfClosing) return open.end;
  return skipJsxChildren(src, open.end, tag.name).end;
}

// Scan JSX children from i. Returns { end, exprs } where exprs are [start, end) ranges of
// top-level {...} expression containers in these children (start at '{', end after '}').
function skipJsxChildren(src, i, name) {
  const exprs = [];
  while (i < src.length) {
    const c = src[i];
    if (c === '{') {
      const end = matchBrace(src, i);
      exprs.push([i, end]);
      i = end;
      continue;
    }
    if (c === '<' && src[i + 1] === '/') {
      const close = src.indexOf('>', i);
      return { end: close < 0 ? src.length : close + 1, exprs };
    }
    if (c === '<') {
      const t = jsxTagAt(src, i);
      if (t) { i = skipJsxElement(src, i); continue; }
    }
    i++;
  }
  return { end: src.length, exprs };
}

// src[open] === '{'. Returns the index after the matching '}', skipping strings, regex
// literals, and nested JSX elements.
function matchBrace(src, open) {
  let depth = 0;
  let i = open;
  while (i < src.length) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '\x60') { i = skipString(src, i); continue; }
    if (c === '/' && src[i + 1] !== '/' && src[i + 1] !== '*' && regexAllowed(src, i)) { i = skipRegex(src, i); continue; }
    if (c === '{') { depth++; i++; continue; }
    if (c === '}') { depth--; i++; if (depth === 0) return i; continue; }
    if (c === '<' && depth > 0) {
      const t = jsxTagAt(src, i);
      if (t) { i = skipJsxElement(src, i); continue; }
    }
    i++;
  }
  return src.length;
}

// End (exclusive) of the JSX opening tag that starts at start: the first '>' outside quoted
// strings and balanced {...} prop expressions, so '=>' inside a prop does not end the tag.
function tagEnd(src, start) {
  let i = start + 1;
  while (i < src.length) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '\x60') { i = skipString(src, i); continue; }
    if (c === '{') { i = matchBrace(src, i); continue; }
    if (c === '>') return i;
    i++;
  }
  return src.length;
}

// All JSX expression containers in a .tsx/.jsx source, as the expression text inside {...}.
function jsxExpressions(src) {
  const out = [];
  const visit = (exprStart, exprEnd) => {
    // Inside an expression container: JS code that may itself contain JSX elements.
    let i = exprStart;
    while (i < exprEnd) {
      const c = src[i];
      if (c === '"' || c === "'" || c === '\x60') { i = skipString(src, i); continue; }
      if (c === '/' && src[i + 1] !== '/' && src[i + 1] !== '*' && regexAllowed(src, i)) { i = skipRegex(src, i); continue; }
      if (c === '<') {
        const t = jsxTagAt(src, i);
        if (t) {
          const open = readOpenTag(src, i, t.name);
          collectTagExprs(src, i, open, t.name, out, visit);
          i = open.selfClosing ? open.end : skipJsxChildren(src, open.end, t.name).end;
          continue;
        }
      }
      i++;
    }
  };
  const top = { i: 0 };
  while (top.i < src.length) {
    const c = src[top.i];
    if (c === '"' || c === "'" || c === '\x60') { top.i = skipString(src, top.i); continue; }
    if (c === '/' && src[top.i + 1] !== '/' && src[top.i + 1] !== '*' && regexAllowed(src, top.i)) { top.i = skipRegex(src, top.i); continue; }
    if (c === '<') {
      const t = jsxTagAt(src, top.i);
      if (t) {
        const open = readOpenTag(src, top.i, t.name);
        collectTagExprs(src, top.i, open, t.name, out, visit);
        top.i = open.selfClosing ? open.end : skipJsxChildren(src, open.end, t.name).end;
        continue;
      }
    }
    top.i++;
  }
  return out;
}

// Attribute expressions tag={...} and children expressions of this element.
function collectTagExprs(src, start, open, name, out, visit) {
  let i = start + 1 + name.length;
  while (i < open.end) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '\x60') { i = skipString(src, i); continue; }
    if (c === '{') {
      const end = matchBrace(src, i);
      out.push(src.slice(i + 1, end - 1));
      visit(i + 1, end - 1);
      i = end;
      continue;
    }
    i++;
  }
  if (open.selfClosing) return;
  const kids = skipJsxChildren(src, open.end, name);
  for (const [a, b] of kids.exprs) {
    out.push(src.slice(a + 1, b - 1));
    visit(a + 1, b - 1);
  }
}

// Does the expression branch on a forbidden field with &&, ||, ??, or a ternary?
function branchesOn(expr, field) {
  if (!field.test(expr)) return false;
  // Conditional operators outside of nested JSX attribute text.
  return /&&|\|\||\?\?|\?(?!\.)/.test(expr);
}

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
    // Only real JSX expression containers ({...} in children or tag={...} attributes), at any
    // nesting depth. TS interfaces/types, function bodies, and object literals are not JSX.
    for (const expr of jsxExpressions(f.src)) {
      const hit = expr.match(field);
      if (!hit || !branchesOn(expr, field)) continue;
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
      const start = Math.max(f.src.lastIndexOf('<', m.index), 0);
      const tag = f.src.slice(start, tagEnd(f.src, start));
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
