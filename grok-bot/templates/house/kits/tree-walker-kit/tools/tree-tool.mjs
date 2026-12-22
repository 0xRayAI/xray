#!/usr/bin/env node
// tree-tool.mjs: the small, product-agnostic tool of the tree-walker kit. Node 18+, no dependencies.
//
//   node tools/tree-tool.mjs check   <tree.json> [--repo <dir>] [--rules <RULES.md>] [--write]
//        validate, classify every leaf, hash the tree. Without --repo/--rules this is the original
//        structural check. With --repo it also proves every site (file exists, line within the file,
//        symbol present) and every coverage claim (proof tier >= gate, bound test exists). With --rules
//        every cited R-* id must be defined in that rules file. A stale meta.leafCount always fails.
//   node tools/tree-tool.mjs report  <tree.json>               counts per walk class, then the open rule gaps as markdown
//   node tools/tree-tool.mjs fold    <tree.json> <fold.json> [--write]   apply one logged ruling or release to the tree
//   node tools/tree-tool.mjs diff    <old.json> <new.json>     leaves and invariants added, removed or changed (found through the Merkle roots)
//   node tools/tree-tool.mjs verify  <STEPS.md> [--tree <tree.json>] [--strict]
//        check the hash chain, the LEAF lines and the receipt of a walk record. The summary counts
//        issued receipts and historical leaves. A GAP or "not revalidated" leaf with a NOT ISSUED
//        receipt is well-formed history: it exits 0 and the summary says "not proof", not "chain ok".
//        --strict exits 1 unless the receipt is PASS and
//        every leaf is PASS, so history is not current proof. With --tree every LEAF and RECEIPT must
//        be bound to a leaf_id in the tree, a build, and the leaf's exact scenario, and the RECEIPT
//        root must match the tree root. Every LEAF must also record leafHash <leaf.hash>; a changed
//        leaf expires the receipt (STALE RECEIPT). With --repo, check records codeHash on every
//        leaf/invariant that has sites (sha256 of the site files' contents, sorted by path);
//        verify --tree --repo then requires codeHash on the LEAF line to match the live files, so an
//        edited source file expires the receipt too.
//   node tools/tree-tool.mjs nodehash <prevHash> <action> <observed>   print the hash a STEPS line must carry
//
// Exit code 0 = ok, 1 = a check failed, 2 = bad usage. Nothing here touches the network or git.
import { readFileSync, writeFileSync, copyFileSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const GAP_FIRST_WORDS = ['OPEN', 'RULED', 'ANSWERED-TABLES', 'ANSWERED-DOC', 'NO-RULE', 'PENDING'];
const GAPS = ['RULE-GAP', 'CODE-DRIFT', 'UNWALKABLE', 'UNDECOMPOSED'];
const CLASSES = ['ready', 'ready-red', 'ready-doc', 'blocked-rule', 'unwalkable', 'unit-only', 'blocked-undecomposed', 'alias'];
export const TIERS = ['unit', 'integration', 'e2e', 'live-walk'];
const RULE_ID = /R-[A-Za-z0-9-]+/g;
const INV_STATUS = ['ok', 'broken'];

const load = (p) => JSON.parse(readFileSync(p, 'utf8'));
const leavesOf = (t) => t.components.flatMap((c) => c.choices.flatMap((x) => x.leaves.map((l) => ({ c, x, l }))));
const firstWord = (s) => String(s || '').split(/[\s:]/)[0] || 'OPEN';
const fail = (msg) => { console.error(msg); process.exit(1); };
const byId = (a, b) => a.id.localeCompare(b.id);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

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

// ---- sites -------------------------------------------------------------------------------
// A site is { file, line | lineStart/lineEnd, symbol? } or the string "file:line#symbol"
// (also "file:start-end#symbol"; "#symbol" is optional).
export function parseSite(s) {
  if (s && typeof s === 'object' && !Array.isArray(s)) {
    const start = s.lineStart ?? s.line;
    const end = s.lineEnd ?? start;
    return { file: s.file, start, end, symbol: s.symbol, raw: s.file + ':' + start + (end !== start ? '-' + end : '') + (s.symbol ? '#' + s.symbol : '') };
  }
  if (typeof s !== 'string') return { error: 'site is neither an object nor a string: ' + JSON.stringify(s) };
  const m = /^(.+?):(\d+)(?:-(\d+))?(?:#(.+))?$/.exec(s.trim());
  if (!m) return { error: 'site "' + s + '" is not file:line#symbol' };
  const start = Number(m[2]); const end = m[3] ? Number(m[3]) : start;
  return { file: m[1], start, end, symbol: m[4] ? m[4].trim() : undefined, raw: s.trim() };
}
const siteKey = (s) => { const p = parseSite(s); return p.error ? String(s) : p.raw; };

// ---- cross-step invariants ---------------------------------------------------------------
function checkInvariants(t, issues) {
  if (!has(t, 'invariants')) return null;
  if (!Array.isArray(t.invariants)) { issues.push('invariants must be an array'); return null; }
  const seen = new Set();
  const leafIds = new Set(leavesOf(t).map(({ l }) => l.id));
  for (const inv of t.invariants) {
    const id = inv && inv.id ? inv.id : '?';
    if (!inv || typeof inv !== 'object') { issues.push('invariant ' + id + ' is not an object'); continue; }
    if (!inv.id) issues.push('invariant ? has no id');
    if (seen.has(inv.id)) issues.push('duplicate invariant id ' + inv.id);
    seen.add(inv.id);
    if (!/^R-[A-Za-z0-9-]+$/.test(String(inv.rule || ''))) issues.push('invariant ' + id + ' has no rule id');
    if (!String(inv.carries || '').trim()) issues.push('invariant ' + id + ' has no carries');
    if (!Array.isArray(inv.sites) || inv.sites.length === 0) issues.push('invariant ' + id + ' has no sites');
    else for (const s of inv.sites) { const p = parseSite(s); if (p.error) issues.push('invariant ' + id + ': ' + p.error); else if (!p.file) issues.push('invariant ' + id + ': site has no file'); }
    const edges = Array.isArray(inv.edges) ? inv.edges.filter((e) => String(e || '').trim()) : [];
    if (edges.length === 0) issues.push('invariant ' + id + ' has no edges');
    if (inv.status !== undefined && !INV_STATUS.includes(inv.status)) issues.push('invariant ' + id + ' has unknown status ' + inv.status);
    if (inv.status === 'broken' && !String(inv.finding || '').trim()) issues.push('invariant ' + id + ' is broken but names no finding');
    if (inv.status === 'broken' && inv.finding && !leafIds.has(inv.finding) && !/^[A-Za-z0-9#._-]+$/.test(String(inv.finding))) issues.push('invariant ' + id + ' finding ' + inv.finding + ' is not a leaf or finding id');
    const sites = (Array.isArray(inv.sites) ? inv.sites : []).map(siteKey).sort();
    inv.hash = sha([inv.rule || '', String(inv.carries || '').trim(), sites.join(','), edges.map(String).sort().join(',')].join('|')).slice(0, 16);
  }
  return sha(t.invariants.slice().sort(byId).map((i) => i.hash).join('|')).slice(0, 16);
}

// Merkle build. leaf = sha256(ruleText|path|expected); choice = sha256(its leaf hashes in id order);
// component = sha256(its choice hashes in id order); root = sha256(component hashes in id order).
// When the tree carries invariants[], root = sha256(component hashes|invariants:invariantsHash), so
// dropping or editing any invariant, site or edge changes the root. A tree without invariants[]
// keeps the original root formula.
// A change to one leaf changes only the hashes on its way up, so diff finds it without reading every leaf.
export function build(t) {
  const issues = [];
  const ids = new Set(leavesOf(t).map(({ l }) => l.id));
  const seen = new Set();
  const seenPath = new Map();
  for (const c of t.components) {
    for (const x of c.choices) {
      checkUse(x, issues);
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
        const [k, why] = classify(l);
        l.walk = k; l.walkWhy = why;
        l.hash = sha((x.ruleText || '') + '|' + l.path + '|' + l.expected).slice(0, 16);
      }
      x.hash = sha(x.leaves.slice().sort(byId).map((l) => l.hash).join('|')).slice(0, 16);
    }
    c.hash = sha(c.choices.slice().sort(byId).map((x) => x.hash).join('|')).slice(0, 16);
  }
  t.meta = t.meta || {};
  const comps = t.components.slice().sort(byId).map((c) => c.hash).join('|');
  const invHash = checkInvariants(t, issues);
  if (has(t, 'invariants') && Array.isArray(t.invariants)) {
    t.meta.invariantsHash = invHash;
    t.meta.root = sha(comps + '|invariants:' + invHash).slice(0, 16);
  } else {
    delete t.meta.invariantsHash;
    t.meta.root = sha(comps).slice(0, 16);
  }
  return issues;
}

// A choice is a use case. Main is required. An alternate or an exception is required.
// A walked leaf cites its rule: the choice has a rule id, and expected starts with "rule:"
// or contains that id. A RULE-GAP may say ASK OWNER instead.
function checkUse(x, issues) {
  const u = x.usecases || {};
  const alt = Array.isArray(u.alt) ? u.alt.filter((s) => String(s || '').trim()) : [];
  const exc = Array.isArray(u.exc) ? u.exc.filter((s) => String(s || '').trim()) : [];
  if (!String(u.main || '').trim()) issues.push('choice ' + (x.id || '?') + ' has no main use case');
  if (alt.length + exc.length < 1) issues.push('choice ' + (x.id || '?') + ' has no alternate or exception path');
}

function citeRule(x, l, issues) {
  if (l.gap === 'RULE-GAP' || l.gap === 'UNDECOMPOSED') return;
  const rule = String(x.rule || '');
  const exp = String(l.expected || '');
  if (!/^R-[A-Za-z0-9-]+$/.test(rule)) issues.push('choice ' + (x.id || '?') + ' has no rule id');
  const cites = exp.toLowerCase().startsWith('rule:') || (rule && exp.includes(rule));
  if (!cites) issues.push('leaf ' + l.id + ' expected does not cite a rule');
}

// ---- proof-backed checks -----------------------------------------------------------------
const leafSites = (l) => [].concat(l.codeRef ? (Array.isArray(l.codeRef) ? l.codeRef : [l.codeRef]) : [], Array.isArray(l.sites) ? l.sites : (l.sites ? [l.sites] : []));

// codeHash: sha256 over each distinct site file as "<path>\0<contents>\0", files sorted by path, first 12 hex.
// A missing file hashes as "<path>\0<missing>\0" so deleting a file also expires receipts.
export function codeHashOf(repo, sites) {
  const files = [...new Set(sites.map((x) => parseSite(x)).filter((p) => !p.error && p.file).map((p) => p.file))].sort();
  if (files.length === 0) return undefined;
  const h = createHash('sha256');
  for (const f of files) {
    const text = readRepoFile(repo, f);
    h.update(f + '\0' + (text === null ? '<missing>' : text) + '\0');
  }
  return h.digest('hex').slice(0, 12);
}

export function stampCodeHashes(t, repo) {
  for (const { l } of leavesOf(t)) {
    const ch = codeHashOf(repo, leafSites(l));
    if (ch) l.codeHash = ch; else delete l.codeHash;
  }
  for (const inv of Array.isArray(t.invariants) ? t.invariants : []) {
    const ch = codeHashOf(repo, Array.isArray(inv.sites) ? inv.sites : []);
    if (ch) inv.codeHash = ch; else delete inv.codeHash;
  }
}

export function definedRules(rulesText) {
  return new Set(String(rulesText).match(RULE_ID) || []);
}

function countLines(text) {
  if (text === '') return 0;
  const n = text.split('\n').length;
  return text.endsWith('\n') ? n - 1 : n;
}

const fileCache = new Map();
function readRepoFile(repo, file) {
  const p = isAbsolute(file) ? file : resolve(repo, file);
  if (!fileCache.has(p)) {
    let v = null;
    try { if (existsSync(p) && statSync(p).isFile()) v = readFileSync(p, 'utf8'); } catch { v = null; }
    fileCache.set(p, v);
  }
  return fileCache.get(p);
}

function escapeRe(s) { return s.replace(/[.*+?^$\{\}()|[\]\\]/g, '\\$&'); }
function hasSymbol(text, sym) {
  // a symbol may be a dotted name (obj.method) or a call (fn()); compare on the bare identifier chain
  const s = String(sym).replace(/\(.*$/, '').trim();
  if (!s) return false;
  return new RegExp('(?<![A-Za-z0-9_$])' + escapeRe(s) + '(?![A-Za-z0-9_$])').test(text);
}

function checkSiteInRepo(repo, where, site, issues) {
  const p = parseSite(site);
  if (p.error) { issues.push(where + ': ' + p.error); return; }
  if (!p.file) { issues.push(where + ': site has no file'); return; }
  const text = readRepoFile(repo, p.file);
  if (text === null) { issues.push(where + ': site ' + p.raw + ' file not found in repo'); return; }
  const n = countLines(text);
  const s = Number(p.start), e = Number(p.end);
  if (!Number.isInteger(s) || s < 1) issues.push(where + ': site ' + p.raw + ' line must be >= 1');
  else if (s > n) issues.push(where + ': site ' + p.raw + ' points past EOF (' + p.file + ' has ' + n + ' lines)');
  else if (!Number.isInteger(e) || e < s) issues.push(where + ': site ' + p.raw + ' has an end line before its start');
  else if (e > n) issues.push(where + ': site ' + p.raw + ' range ends past EOF (' + p.file + ' has ' + n + ' lines)');
  if (p.symbol && !hasSymbol(text, p.symbol)) issues.push(where + ': site ' + p.raw + ' names symbol ' + p.symbol + ' which does not appear in ' + p.file);
}

// Required proof tier: leaf.gate when it names a tier; 'unit' when the leaf is unit-only; otherwise 'e2e'.
export function requiredTier(l) {
  if (TIERS.includes(l.gate)) return l.gate;
  return 'e2e';
}

function checkProof(repo, x, l, issues) {
  const claimed = l.covered === true || l.proof !== undefined;
  if (!claimed) return;
  const where = 'leaf ' + l.id;
  if (l.covered === false) { issues.push(where + ' has proof but covered: false'); return; }
  if (l.gate !== undefined && !TIERS.includes(l.gate)) issues.push(where + ' has unknown gate ' + l.gate);
  const proofs = Array.isArray(l.proof) ? l.proof : (l.proof ? [l.proof] : []);
  if (proofs.length === 0) { issues.push(where + ' is marked covered but names no proof'); return; }
  const need = requiredTier(l);
  let best = -1;
  for (const pr of proofs) {
    if (!pr || typeof pr !== 'object') { issues.push(where + ' proof is not an object'); continue; }
    const rank = TIERS.indexOf(pr.tier);
    if (rank < 0) issues.push(where + ' proof has unknown tier ' + pr.tier + ' (one of ' + TIERS.join(', ') + ')');
    else best = Math.max(best, rank);
    const tests = Array.isArray(pr.test) ? pr.test : (pr.test ? [pr.test] : []);
    if (tests.length === 0) { issues.push(where + ' proof names no test (need "<testFile>::<testName>")'); continue; }
    for (const tst of tests) {
      const m = /^(.+?)::(.+)$/.exec(String(tst));
      if (!m) { issues.push(where + ' proof test "' + tst + '" is not "<testFile>::<testName>"'); continue; }
      if (!repo) continue;
      const text = readRepoFile(repo, m[1]);
      if (text === null) { issues.push(where + ' proof test file ' + m[1] + ' not found in repo'); continue; }
      if (!text.includes(m[2].trim())) issues.push(where + ' proof test name "' + m[2].trim() + '" does not appear in ' + m[1]);
    }
  }
  if (best >= 0 && best < TIERS.indexOf(need)) issues.push(where + ' is marked covered by a ' + TIERS[best] + ' proof but its gate requires ' + need);
}

// Strict, repo/rules-backed checks. opts: { repo?, rulesText? }
export function proofCheck(t, opts = {}) {
  const issues = [];
  const leaves = leavesOf(t);
  // leaf count: compared against the recorded value BEFORE any --write, so a stale count always fails.
  if (t.meta && t.meta.leafCount !== undefined && t.meta.leafCount !== leaves.length) {
    issues.push('meta.leafCount is ' + t.meta.leafCount + ' but the tree has ' + leaves.length + ' leaves');
  }
  if (opts.rulesText !== undefined) {
    const def = definedRules(opts.rulesText);
    const miss = (where, id) => { if (!def.has(id)) issues.push(where + ' cites rule ' + id + ' which is not defined in the rules file'); };
    for (const c of t.components) for (const x of c.choices) {
      if (x.rule) miss('choice ' + x.id, x.rule);
      for (const l of x.leaves) for (const id of new Set(String(l.expected || '').match(RULE_ID) || [])) miss('leaf ' + l.id, id);
    }
    for (const inv of Array.isArray(t.invariants) ? t.invariants : []) if (inv && inv.rule) miss('invariant ' + inv.id, inv.rule);
  }
  for (const { l } of leaves) {
    if (opts.repo) for (const s of leafSites(l)) checkSiteInRepo(opts.repo, 'leaf ' + l.id, s, issues);
    else for (const s of leafSites(l)) { const p = parseSite(s); if (p.error) issues.push('leaf ' + l.id + ': ' + p.error); }
    checkProof(opts.repo, null, l, issues);
  }
  if (opts.repo) for (const inv of Array.isArray(t.invariants) ? t.invariants : []) {
    for (const s of Array.isArray(inv.sites) ? inv.sites : []) checkSiteInRepo(opts.repo, 'invariant ' + inv.id, s, issues);
  }
  return issues;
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

function parseSteps(text) {
  const nodes = []; const leaves = []; let receipt = null; let prev = '000000000000'; const errors = [];
  for (const line of text.split('\n')) {
    const p = line.split(' | ');
    const get = (k) => { const hit = p.find((s) => s.startsWith(k + ' ')); return hit ? hit.slice(k.length + 1).trim() : ''; };
    const keys = p.map((s) => s.split(' ')[0]);
    if (p[0].startsWith('NODE ')) {
      const row = { id: p[0].slice(5), prev: get('prev'), action: get('action'), observed: get('observed'), hash: get('hash') };
      if (row.prev !== prev) errors.push('node ' + row.id + ': prev ' + row.prev + ' but the chain is at ' + prev);
      const want = sha(row.prev + '|' + row.action + '|' + row.observed).slice(0, 12);
      if (row.hash !== want) errors.push('node ' + row.id + ': hash ' + row.hash + ' but the line hashes to ' + want);
      prev = row.hash; nodes.push(row);
    } else if (p[0].startsWith('LEAF ')) {
      const id = p[0].slice(5).trim(); const last = get('last');
      if (!nodes.some((n) => n.hash === last)) errors.push('leaf ' + id + ': last node ' + last + ' is not in the chain');
      leaves.push({ id, leaf_id: get('leaf_id'), build: get('build'), scenario: get('scenario'), leafHash: get('leafHash'), codeHash: get('codeHash'), hasLeafId: keys.includes('leaf_id'), hash: last, result: p[p.length - 1].trim() });
    } else if (p[0].startsWith('RECEIPT')) {
      receipt = { hash: get('receipt'), build: get('build'), root: get('root'), verdict: p[p.length - 1].trim() };
    }
  }
  return { nodes, leaves, receipt, errors };
}

export function receiptOf(leafList) {
  return sha(leafList.slice().sort(byId).map((l) => l.hash).join('|')).slice(0, 12);
}

// A historical leaf is a record of an old walk. It is not proof of this build.
function isHistoricalResult(result) {
  const text = String(result || '');
  return /^GAP\b/i.test(text) || /not revalidated/i.test(text);
}

function verifyCounts(steps) {
  const historical = steps.leaves.filter((leaf) => isHistoricalResult(leaf.result)).length;
  const issued = steps.receipt && steps.receipt.verdict === 'PASS' ? 1 : 0;
  return { issued, historical };
}

// --strict is the gate that current proof must pass. History stays valid without it.
function strictProofErrors(steps) {
  const errors = [];
  if (!steps.receipt || steps.receipt.verdict !== 'PASS') errors.push('strict: receipt is not issued');
  if (steps.leaves.length === 0) errors.push('strict: no leaf recorded');
  for (const leaf of steps.leaves) {
    if (leaf.result !== 'PASS') errors.push('strict: leaf ' + leaf.id + ' is not proof of the current build (' + leaf.result + ')');
  }
  return errors;
}

// Bound walk receipts: every LEAF names a leaf of the tree (by its id, or by an explicit leaf_id),
// carries the build it walked and the scenario it ran; a leaf that declares scenario must match it
// exactly. The RECEIPT carries the same build and the tree root.
export function bindCheck(steps, t, repo) {
  const errors = [];
  build(t);
  const byLeaf = new Map(leavesOf(t).map(({ l }) => [l.id, l]));
  const builds = new Set();
  for (const lf of steps.leaves) {
    const id = lf.leaf_id || lf.id;
    if (lf.hasLeafId && lf.leaf_id !== lf.id) errors.push('leaf ' + lf.id + ': leaf_id ' + lf.leaf_id + ' disagrees with the LEAF id');
    const leaf = byLeaf.get(id);
    if (!leaf) errors.push('leaf ' + lf.id + ': leaf_id ' + id + ' is not in the tree');
    if (!lf.build) errors.push('leaf ' + lf.id + ': no build (commit or tarball) recorded'); else builds.add(lf.build);
    if (!lf.scenario) errors.push('leaf ' + lf.id + ': no scenario recorded');
    if (leaf && leaf.scenario && lf.scenario && lf.scenario !== leaf.scenario) errors.push('leaf ' + lf.id + ': scenario ' + lf.scenario + ' but the tree leaf requires ' + leaf.scenario);
    if (!lf.leafHash) errors.push('leaf ' + lf.id + ': no leafHash recorded');
    else if (leaf && lf.leafHash !== leaf.hash) errors.push('STALE RECEIPT: leafHash expired for leaf ' + lf.id + ' (receipt ' + lf.leafHash + ', tree ' + leaf.hash + ')');
    if (repo && leaf && leafSites(leaf).length) {
      const live = codeHashOf(repo, leafSites(leaf));
      if (!lf.codeHash) errors.push('leaf ' + lf.id + ': no codeHash recorded (required with --repo when the leaf has sites)');
      else if (lf.codeHash !== live) errors.push('STALE RECEIPT: codeHash expired for leaf ' + lf.id + ' (receipt ' + lf.codeHash + ', live files ' + live + ')');
    }
  }
  if (builds.size > 1) errors.push('leaves were walked on different builds: ' + [...builds].join(', '));
  if (!steps.receipt) errors.push('no RECEIPT line to bind to the tree');
  else {
    if (!steps.receipt.build) errors.push('receipt: no build recorded');
    else if (builds.size && !builds.has(steps.receipt.build)) errors.push('receipt build ' + steps.receipt.build + ' does not match the leaves build ' + [...builds].join(', '));
    if (!steps.receipt.root) errors.push('receipt: no root recorded');
    else if (steps.receipt.root !== t.meta.root) errors.push('receipt root ' + steps.receipt.root + ' does not match the tree root ' + t.meta.root);
  }
  return errors;
}

export { parseSteps };

function optVal(argv, name) {
  const i = argv.indexOf(name);
  if (i < 0) return undefined;
  const v = argv[i + 1];
  if (!v || v.startsWith('--')) { console.error(name + ' needs a value'); process.exit(2); }
  return v;
}

export function main(argv) {
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--repo' || argv[i] === '--rules' || argv[i] === '--tree') { i++; continue; }
    if (argv[i].startsWith('--')) continue;
    positional.push(argv[i]);
  }
  const [cmd, a, b, c3] = positional;
  const flag = argv.includes('--write');
  if (cmd === 'check' && a) {
    const repo = optVal(argv, '--repo');
    const rules = optVal(argv, '--rules');
    if (repo && (!existsSync(repo) || !statSync(repo).isDirectory())) fail('--repo ' + repo + ' is not a directory');
    if (rules && !existsSync(rules)) fail('--rules ' + rules + ' not found');
    const t = load(a);
    const recorded = t.meta ? t.meta.leafCount : undefined;
    const issues = build(t);
    if (repo) stampCodeHashes(t, repo);
    issues.push(...proofCheck(t, { repo, rulesText: rules !== undefined ? readFileSync(rules, 'utf8') : undefined }));
    const inv = Array.isArray(t.invariants) ? ' | invariants ' + t.invariants.length + ' (' + t.invariants.filter((i) => i.status === 'broken').length + ' broken)' : '';
    const proven = leavesOf(t).filter(({ l }) => l.covered === true).length;
    console.log('root ' + t.meta.root + ' | leaves ' + leavesOf(t).length + inv + ' | covered ' + proven + ' | ' + JSON.stringify(counts(t)));
    for (const i of issues) console.log('ISSUE ' + i);
    // --write records hashes and classes; it never repairs a stale leafCount.
    if (flag) { if (recorded !== undefined) t.meta.leafCount = recorded; writeFileSync(a, JSON.stringify(t, null, 1) + '\n'); }
    return issues.length ? 1 : 0;
  } else if (cmd === 'report' && a) {
    const t = load(a); build(t);
    console.log('root ' + t.meta.root + '\n' + JSON.stringify(counts(t)) + '\n'); console.log(openGaps(t));
    return 0;
  } else if (cmd === 'fold' && a && b) {
    const t = load(a); const f = load(b);
    if (!f.id) fail('fold file needs an id (the entry id of the logged ruling or the release)');
    if ((t.meta?.folds || []).includes(f.id)) fail('fold ' + f.id + ' is already applied');
    build(t); const before = t.meta.root; const log = applyFold(t, f); const issues = build(t);
    console.log('fold ' + f.id + ': ' + log.length + ' ops | root ' + before + ' -> ' + t.meta.root + ' | ' + JSON.stringify(counts(t)));
    for (const i of issues) console.log('ISSUE ' + i);
    if (flag && !issues.length) {
      const snap = a.replace(/\.json$/, '') + '.before-' + f.id + '.json';
      if (existsSync(snap)) fail('snapshot ' + snap + ' exists; never overwrite one');
      copyFileSync(a, snap); writeFileSync(a, JSON.stringify(t, null, 1) + '\n'); console.log('wrote ' + a + ' (snapshot ' + snap + ')');
    }
    return issues.length ? 1 : 0;
  } else if (cmd === 'diff' && a && b) {
    const o = load(a); const n = load(b); build(o); build(n);
    if (o.meta.root === n.meta.root) { console.log('same root ' + o.meta.root); return 0; }
    console.log('root ' + o.meta.root + ' -> ' + n.meta.root);
    const om = new Map(leavesOf(o).map(({ l }) => [l.id, l])); const nm = new Map(leavesOf(n).map(({ l }) => [l.id, l]));
    for (const [id, l] of nm) { if (!om.has(id)) console.log('ADDED   ' + id); else if (om.get(id).hash !== l.hash) console.log('CHANGED ' + id); }
    for (const id of om.keys()) if (!nm.has(id)) console.log('REMOVED ' + id);
    const oi = new Map((Array.isArray(o.invariants) ? o.invariants : []).map((i) => [i.id, i]));
    const ni = new Map((Array.isArray(n.invariants) ? n.invariants : []).map((i) => [i.id, i]));
    for (const [id, i] of ni) { if (!oi.has(id)) console.log('INV ADDED   ' + id); else if (oi.get(id).hash !== i.hash) console.log('INV CHANGED ' + id); }
    for (const id of oi.keys()) if (!ni.has(id)) console.log('INV REMOVED ' + id);
    return 0;
  } else if (cmd === 'verify' && a) {
    const treePath = optVal(argv, '--tree');
    const strict = argv.includes('--strict');
    const s = parseSteps(readFileSync(a, 'utf8')); const errors = s.errors.slice();
    const allPass = s.leaves.length > 0 && s.leaves.every((l) => l.result === 'PASS');
    if (s.receipt) {
      if (allPass && s.receipt.verdict !== 'PASS') errors.push('every leaf passed but the receipt is not issued');
      if (!allPass && s.receipt.verdict === 'PASS') errors.push('a receipt cannot be issued while a leaf is not PASS');
      if (s.receipt.verdict === 'PASS' && s.receipt.hash !== receiptOf(s.leaves)) errors.push('receipt ' + s.receipt.hash + ' but the leaf hashes give ' + receiptOf(s.leaves));
    }
    if (treePath) {
      if (!existsSync(treePath)) fail('--tree ' + treePath + ' not found');
      const repo = optVal(argv, '--repo');
      if (repo && (!existsSync(repo) || !statSync(repo).isDirectory())) fail('--repo ' + repo + ' is not a directory');
      errors.push(...bindCheck(s, load(treePath), repo));
    }
    if (strict) errors.push(...strictProofErrors(s));
    const counts = verifyCounts(s);
    const proved = counts.issued === 1 && counts.historical === 0 && s.leaves.length > 0 && s.leaves.every((leaf) => leaf.result === 'PASS');
    const status = errors.length ? errors.length + ' error(s)' : (proved ? 'chain ok' : 'not proof');
    const summary = 'nodes ' + s.nodes.length + ' | leaves ' + s.leaves.length + ' | receipt ' + (s.receipt ? s.receipt.verdict : 'none') + ' | issued ' + counts.issued + ' | historical ' + counts.historical + (treePath ? ' | bound to ' + treePath : '') + ' | ' + status;
    process.stdout.write(summary + '\n');
    for (const e of errors) process.stdout.write('ERROR ' + e + '\n');
    return errors.length ? 1 : 0;
  } else if (cmd === 'nodehash' && a && b && c3) {
    console.log(sha(a + '|' + b + '|' + c3).slice(0, 12));
    return 0;
  }
  console.error('usage: tree-tool.mjs check|report|fold|diff|verify|nodehash ... (see the header of this file)');
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exit(main(process.argv.slice(2)));
}
