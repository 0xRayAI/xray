#!/usr/bin/env node
// tree-tool.mjs: the small, product-agnostic tool of the tree-walker kit. Node 18+, no dependencies.
//
//   node tools/tree-tool.mjs check   <tree.json> [--write] [--repo <dir>] [--strict] [--json]  validate, classify every leaf, hash the tree
//   node tools/tree-tool.mjs report  <tree.json>               counts per walk class, then the open rule gaps as markdown
//   node tools/tree-tool.mjs fold    <tree.json> <fold.json> [--write]   apply one logged ruling or release to the tree
//   node tools/tree-tool.mjs diff    <old.json> <new.json>     leaves added, removed or changed (found through the Merkle roots)
//   node tools/tree-tool.mjs verify  <STEPS.md>                check the hash chain, the LEAF lines and the receipt of a walk record
//   node tools/tree-tool.mjs nodehash <prevHash> <action> <observed>   print the hash a STEPS line must carry
//
// Exit code 0 = ok, 1 = a check failed, 2 = bad usage. Nothing here touches the network or git.
import { readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const GAP_FIRST_WORDS = ['OPEN', 'RULED', 'ANSWERED-TABLES', 'ANSWERED-DOC', 'NO-RULE', 'PENDING'];
const GAPS = ['RULE-GAP', 'CODE-DRIFT', 'UNWALKABLE', 'UNDECOMPOSED'];
const CLASSES = ['ready', 'ready-red', 'ready-doc', 'blocked-rule', 'unwalkable', 'unit-only', 'blocked-undecomposed', 'alias'];

const load = (p) => JSON.parse(readFileSync(p, 'utf8'));
const leavesOf = (t) => t.components.flatMap((c) => c.choices.flatMap((x) => x.leaves.map((l) => ({ c, x, l }))));
const firstWord = (s) => String(s || '').split(/[\s:]/)[0] || 'OPEN';
const fail = (msg) => { console.error(msg); process.exit(1); };

// Extract repo-relative file paths from an owner/code string such as "src/lib/foo.ts:bar",
// "src/lib/foo.ts#bar; src/lib/baz.ts:qux", or plain "src/lib/foo.ts". Ignores prose like "N/A".
function extractFilePaths(ref) {
  const raw = String(ref || '').trim();
  if (!raw) return [];
  const out = [];
  for (const seg of raw.split(/[;,]/)) {
    const token = seg.trim().split(/[\s:#(]/)[0].replace(/[.,;:'"\)]+$/, '');
    if (token && /\.[a-z0-9]{1,8}$/i.test(token)) out.push(token);
  }
  return out;
}

// The first word of gapStatus is read by the tool. An unknown first word counts as OPEN, on purpose:
// a status that is not understood must never look like a settled rule.
export function gapKind(l) {
  const w = firstWord(l.gapStatus);
  return GAP_FIRST_WORDS.includes(w) ? w : 'OPEN';
}

// walk class: what the walker does with a leaf. Order matters; the first match wins.
export function classify(l) {
  if (l.alias) return ['alias', 'walk it as ' + l.alias];
  if (l.gap === 'UNDECOMPOSED') return ['blocked-undecomposed', 'component not broken into leaves yet'];
  if (l.gap === 'UNWALKABLE') return ['unwalkable', l.reason || 'irreversible, held, or a setup the test environment cannot build'];
  if (l.gate === 'unit') return ['unit-only', 'users cannot see the change; the unit test going red then green is the gate'];
  if (l.gap === 'RULE-GAP') {
    const k = gapKind(l);
    if (k === 'RULED' || k === 'ANSWERED-TABLES') return ['ready', 'rule present (' + k + ')'];
    if (k === 'NO-RULE') return ['ready', 'no rule needed; record the state seen'];
    if (k === 'ANSWERED-DOC') return ['ready-doc', 'only a design doc states the rule; the owner has not accepted it yet'];
    return ['blocked-rule', 'open rule question for the owner'];
  }
  if (l.gap === 'CODE-DRIFT') return ['ready-red', 'rule present, the product disagrees: expect RED, record it, do not fix it'];
  return ['ready', 'rule present'];
}

// Merkle build. leaf = sha256(ruleText|path|expected); choice = sha256(its leaf hashes in id order);
// component = sha256(its choice hashes in id order); root = sha256(component hashes in id order).
// A change to one leaf changes only the hashes on its way up, so diff finds it without reading every leaf.
export function build(t, opts = {}) {
  const issues = [];
  const repoDir = opts.repo ? resolve(opts.repo) : null;
  const rulesMap = t.rules && typeof t.rules === 'object' && !Array.isArray(t.rules) ? t.rules : null;
  const ids = new Set(leavesOf(t).map(({ l }) => l.id));
  const seen = new Set();
  const seenPath = new Map();
  for (const c of t.components) {
    for (const x of c.choices) {
      checkUse(x, issues);
      if (rulesMap && x.rule) {
        for (const part of String(x.rule).split('+').map((s) => s.trim()).filter(Boolean)) {
          if (!Object.prototype.hasOwnProperty.call(rulesMap, part)) {
            issues.push('choice ' + (x.id || '?') + ' references unknown rule ' + part);
          }
        }
      }
      for (const l of x.leaves) {
        if (seen.has(l.id)) issues.push('duplicate leaf id ' + l.id);
        seen.add(l.id);
        for (const f of ['id', 'path', 'expected']) if (!l[f]) issues.push('leaf ' + (l.id || '?') + ' has no ' + f);
        citeRule(x, l, issues);
        if (l.path) {
          if (seenPath.has(l.path)) issues.push('leaf ' + l.id + ' repeats the path of ' + seenPath.get(l.path));
          else seenPath.set(l.path, l.id);
        }
        if (l.gap && !GAPS.includes(l.gap)) issues.push('leaf ' + l.id + ' has unknown gap ' + l.gap);
        if (l.gap === 'RULE-GAP' && !GAP_FIRST_WORDS.includes(firstWord(l.gapStatus))) issues.push('leaf ' + l.id + ' gapStatus must start with one of ' + GAP_FIRST_WORDS.join(', ') + ' (read as OPEN otherwise)');
        if (!l.gap && /^ASK OWNER/i.test(l.expected || '')) issues.push('leaf ' + l.id + ' says ASK OWNER but has no RULE-GAP flag');
        if (l.alias && !ids.has(l.alias)) issues.push('leaf ' + l.id + ' aliases a missing leaf ' + l.alias);
        checkCoverageAndRepo(l, repoDir, issues);
        const [k, why] = classify(l);
        l.walk = k; l.walkWhy = why;
        l.hash = sha((x.ruleText || '') + '|' + l.path + '|' + l.expected).slice(0, 16);
      }
      x.hash = sha(x.leaves.slice().sort((a, b) => a.id.localeCompare(b.id)).map((l) => l.hash).join('|')).slice(0, 16);
    }
    c.hash = sha(c.choices.slice().sort((a, b) => a.id.localeCompare(b.id)).map((x) => x.hash).join('|')).slice(0, 16);
  }
  t.meta = t.meta || {};
  t.meta.root = sha(t.components.slice().sort((a, b) => a.id.localeCompare(b.id)).map((c) => c.hash).join('|')).slice(0, 16);
  return issues;
}

function checkCoverageAndRepo(l, repoDir, issues) {
  const covFiles = Array.isArray(l.coverageFiles) ? l.coverageFiles.filter((f) => String(f || '').trim()) : [];
  if (l.coverage !== undefined && l.coverage !== null) {
    if (l.coverage === 'covered') {
      if (covFiles.length === 0) issues.push('leaf ' + l.id + ' is marked covered but has empty coverageFiles');
    } else if (l.coverage === 'uncovered') {
      if (covFiles.length > 0) issues.push('leaf ' + l.id + ' is marked uncovered but lists coverageFiles');
    } else {
      issues.push('leaf ' + l.id + ' has unknown coverage ' + l.coverage);
    }
  }
  if (!repoDir) return;
  for (const field of ['owner', 'code']) {
    for (const filePath of extractFilePaths(l[field])) {
      if (!existsSync(resolve(repoDir, filePath))) {
        issues.push('leaf ' + l.id + ' ' + field + ' file not found: ' + filePath);
      }
    }
  }
  for (const cf of covFiles) {
    if (!existsSync(resolve(repoDir, cf))) {
      issues.push('leaf ' + l.id + ' coverageFile not found: ' + cf);
    }
  }
}

// A choice is a use case. Main is required. An alternate or an exception is required.
// A walked leaf cites its rule: the choice has a rule id, and expected starts with "rule:"
// or contains that id (or one of its composite parts). A RULE-GAP may say ASK OWNER instead.
function checkUse(x, issues) {
  const u = x.usecases || {};
  const alt = Array.isArray(u.alt) ? u.alt.filter((s) => String(s || '').trim()) : [];
  const exc = Array.isArray(u.exc) ? u.exc.filter((s) => String(s || '').trim()) : [];
  if (!String(u.main || '').trim()) issues.push('choice ' + (x.id || '?') + ' has no main use case');
  if (alt.length + exc.length < 1) issues.push('choice ' + (x.id || '?') + ' has no alternate or exception path');
}

function citeRule(x, l, issues) {
  if (l.gap === 'RULE-GAP' || l.gap === 'UNDECOMPOSED') return;
  const parts = String(x.rule || '').split('+').map((s) => s.trim()).filter(Boolean);
  const rule = parts.join('+');
  const exp = String(l.expected || '');
  if (parts.length === 0 || !parts.every((p) => /^R-[A-Za-z0-9-]+$/.test(p))) issues.push('choice ' + (x.id || '?') + ' has no rule id');
  const cites = exp.toLowerCase().startsWith('rule:') || (rule && (exp.includes(rule) || parts.some((p) => exp.includes(p))));
  if (!cites) issues.push('leaf ' + l.id + ' expected does not cite a rule');
}

function counts(t) {
  const n = Object.fromEntries(CLASSES.map((k) => [k, 0]));
  for (const { l } of leavesOf(t)) n[l.walk]++;
  return n;
}

function openGaps(t) {
  const rows = leavesOf(t).filter(({ l }) => l.walk === 'blocked-rule');
  const out = ['# Open rule gaps', '', rows.length + ' leaves wait on a rule from the owner. The walker skips them.', ''];
  let cur = '';
  for (const { c, x, l } of rows) {
    if (c.id !== cur) { cur = c.id; out.push('', '## ' + c.id + ' ' + c.name + ' (builder: ' + (c.owner || 'unassigned') + ')', ''); }
    out.push('- **' + l.id + '** (' + x.id + '): ' + String(l.expected).replace(/\s+/g, ' ').slice(0, 160));
  }
  return out.join('\n') + '\n';
}

function applyFold(t, f) {
  const log = [];
  const choiceOf = (id) => t.components.flatMap((c) => c.choices).find((x) => x.id === id);
  for (const op of f.ops || []) {
    if (op.op === 'set') {
      const hit = leavesOf(t).find(({ l }) => l.id === op.leaf);
      if (!hit) fail('fold ' + f.id + ': no leaf ' + op.leaf);
      Object.assign(hit.l, op.fields); log.push('set ' + op.leaf + ' ' + Object.keys(op.fields).join(','));
    } else if (op.op === 'add-leaf') {
      const x = choiceOf(op.choice);
      if (!x) fail('fold ' + f.id + ': no choice ' + op.choice);
      x.leaves.push(op.fields); log.push('add ' + op.fields.id + ' to ' + op.choice);
    } else if (op.op === 'note') {
      const x = choiceOf(op.choice);
      if (!x) fail('fold ' + f.id + ': no choice ' + op.choice);
      (x.gaps = x.gaps || []).push(op.text); log.push('note on ' + op.choice);
    } else fail('fold ' + f.id + ': unknown op ' + op.op);
  }
  t.meta = t.meta || {};
  t.meta.folds = (t.meta.folds || []).concat([f.id]);
  if (f.base) t.meta.base = f.base;
  return log;
}

export function parseSteps(text) {
  const nodes = []; const leaves = []; let receipt = null; const seenHashes = new Set(['000000000000']); const errors = [];
  for (const line of text.split('\n')) {
    const p = line.split(' | ');
    const get = (k) => (p.find((s) => s.startsWith(k + ' ')) || '').slice(k.length + 1);
    if (p[0].startsWith('NODE ')) {
      const action = get('action') || get('click');
      const row = { id: p[0].slice(5), prev: get('prev'), action, observed: get('observed'), hash: get('hash') };
      const prevOk = seenHashes.has(row.prev);
      if (!prevOk) errors.push('node ' + row.id + ': prev ' + row.prev + ' is not a prior verified node hash');
      const want = sha(row.prev + '|' + row.action + '|' + row.observed).slice(0, 12);
      if (row.hash !== want) errors.push('node ' + row.id + ': hash ' + row.hash + ' but the line hashes to ' + want);
      else if (prevOk) seenHashes.add(row.hash);
      nodes.push(row);
    } else if (p[0].startsWith('LEAF ')) {
      const id = p[0].slice(5); const last = get('last');
      if (!nodes.some((n) => n.hash === last)) errors.push('leaf ' + id + ': last node ' + last + ' is not in the chain');
      leaves.push({ id, hash: last, result: p[p.length - 1].trim() });
    } else if (p[0].startsWith('RECEIPT ')) {
      receipt = { hash: get('receipt'), verdict: p[p.length - 1].trim() };
    }
  }
  return { nodes, leaves, receipt, errors };
}

export function receiptOf(leafList) {
  return sha(leafList.slice().sort((a, b) => a.id.localeCompare(b.id)).map((l) => l.hash).join('|')).slice(0, 12);
}

function parseCliArgs(argv) {
  const positional = [];
  const opts = { write: false, strict: false, json: false, repo: null, usageError: null };
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '--write') opts.write = true;
    else if (tok === '--strict') opts.strict = true;
    else if (tok === '--json') opts.json = true;
    else if (tok === '--repo') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) { opts.usageError = '--repo requires a directory path'; break; }
      opts.repo = argv[++i];
    } else if (tok.startsWith('--repo=')) {
      const val = tok.slice('--repo='.length);
      if (!val) { opts.usageError = '--repo requires a directory path'; break; }
      opts.repo = val;
    } else positional.push(tok);
  }
  return { positional, opts };
}

if (process.argv[1] && process.argv[1].endsWith('tree-tool.mjs')) {
  const { positional, opts } = parseCliArgs(process.argv.slice(2));
  if (opts.usageError) { console.error('usage error: ' + opts.usageError); process.exit(2); }
  const [cmd, a, b, c3] = positional;
  if (cmd === 'check' && a) {
    const t = load(a); const issues = build(t, { repo: opts.repo });
    if (opts.json) {
      console.log(JSON.stringify({ ok: issues.length === 0, root: t.meta.root, leaves: leavesOf(t).length, counts: counts(t), issues }, null, 2));
    } else {
      console.log('root ' + t.meta.root + ' | leaves ' + leavesOf(t).length + ' | ' + JSON.stringify(counts(t)));
      for (const i of issues) console.log('ISSUE ' + i);
    }
    if (opts.write) writeFileSync(a, JSON.stringify(t, null, 1) + '\n');
    process.exit(issues.length ? 1 : 0);
  } else if (cmd === 'report' && a) {
    const t = load(a); build(t);
    console.log('root ' + t.meta.root + '\n' + JSON.stringify(counts(t)) + '\n'); console.log(openGaps(t));
  } else if (cmd === 'fold' && a && b) {
    const t = load(a); const f = load(b);
    if (!f.id) fail('fold file needs an id (the entry id of the logged ruling or the release)');
    if ((t.meta?.folds || []).includes(f.id)) fail('fold ' + f.id + ' is already applied');
    build(t); const before = t.meta.root; const log = applyFold(t, f); const issues = build(t);
    console.log('fold ' + f.id + ': ' + log.length + ' ops | root ' + before + ' -> ' + t.meta.root + ' | ' + JSON.stringify(counts(t)));
    for (const i of issues) console.log('ISSUE ' + i);
    if (opts.write && !issues.length) {
      const snap = a.replace(/\.json$/, '') + '.before-' + f.id + '.json';
      if (existsSync(snap)) fail('snapshot ' + snap + ' exists; never overwrite one');
      copyFileSync(a, snap); writeFileSync(a, JSON.stringify(t, null, 1) + '\n'); console.log('wrote ' + a + ' (snapshot ' + snap + ')');
    }
    process.exit(issues.length ? 1 : 0);
  } else if (cmd === 'diff' && a && b) {
    const o = load(a); const n = load(b); build(o); build(n);
    if (o.meta.root === n.meta.root) { console.log('same root ' + o.meta.root); process.exit(0); }
    const om = new Map(leavesOf(o).map(({ l }) => [l.id, l])); const nm = new Map(leavesOf(n).map(({ l }) => [l.id, l]));
    for (const [id, l] of nm) { if (!om.has(id)) console.log('ADDED   ' + id); else if (om.get(id).hash !== l.hash) console.log('CHANGED ' + id); }
    for (const id of om.keys()) if (!nm.has(id)) console.log('REMOVED ' + id);
    process.exit(0);
  } else if (cmd === 'verify' && a) {
    const s = parseSteps(readFileSync(a, 'utf8')); const errors = s.errors.slice();
    const allPass = s.leaves.length > 0 && s.leaves.every((l) => l.result === 'PASS');
    if (s.receipt) {
      if (allPass && s.receipt.verdict !== 'PASS') errors.push('every leaf passed but the receipt is not issued');
      if (!allPass && s.receipt.verdict === 'PASS') errors.push('a receipt cannot be issued while a leaf is not PASS');
      if (s.receipt.verdict === 'PASS' && s.receipt.hash !== receiptOf(s.leaves)) errors.push('receipt ' + s.receipt.hash + ' but the leaf hashes give ' + receiptOf(s.leaves));
    }
    console.log('nodes ' + s.nodes.length + ' | leaves ' + s.leaves.length + ' | receipt ' + (s.receipt ? s.receipt.verdict : 'none') + ' | ' + (errors.length ? errors.length + ' error(s)' : 'chain ok'));
    for (const e of errors) console.log('ERROR ' + e);
    process.exit(errors.length ? 1 : 0);
  } else if (cmd === 'nodehash' && a && b && c3) {
    console.log(sha(a + '|' + b + '|' + c3).slice(0, 12));
  } else {
    console.error('usage: tree-tool.mjs check|report|fold|diff|verify|nodehash ... (see the header of this file)');
    process.exit(2);
  }
}
