#!/usr/bin/env node
// Suit v5 compiled eXo spine. Shared by suit CI, boot, exit-gate and 0xray upskill.
//   suit-gate.mjs [check] [--root <dir>] [--ci] [--turn-start <ISO>] [--seat <seat>]
//   suit-gate.mjs boot [--root <dir>] [--seat <seat>] [--key-file <path>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const house = path.resolve(here, '..');
const tools = path.join(house, 'kits', 'tree-walker-kit', 'tools');

export const SUIT_GATES = Object.freeze([
  'merkle', 'dag', 'burndown', 'writers', 'ui-contracts', 'dist-boot', 'exo-e2e', 'board-reflection',
]);

export function checkSeatKey(file, expectedSha256 = '') {
  let fd;
  try {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.isSymbolicLink()) return { ok: false, error: 'seat key must be a regular file, not a link' };
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    const data = fs.readFileSync(fd);
    if (data.length !== 64) return { ok: false, error: 'seat key must be exactly 64 bytes with no trailing newline' };
    for (const b of data) {
      if (b <= 0x20 || b >= 0x7f) return { ok: false, error: 'seat key must be exactly 64 bytes with no whitespace or trailing newline' };
    }
    const sha256 = createHash('sha256').update(data).digest('hex');
    if (expectedSha256 && expectedSha256.toLowerCase() !== sha256) return { ok: false, error: 'seat key sha256 does not match SEAT_KEYS' };
    return { ok: true, sha256 };
  } catch {
    return { ok: false, error: 'seat key is missing or unreadable' };
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function exists(p) {
  try { fs.lstatSync(p); return true; } catch { return false; }
}

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function parse(argv) {
  const out = { command: 'check', root: '', ci: false, seat: '', keyFile: '', keySha256: '', turnStart: '' };
  let i = 0;
  if (argv[0] && !argv[0].startsWith('-')) { out.command = argv[0]; i = 1; }
  for (; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined || v === '' || v.startsWith('--')) throw new Error(a + ' needs a value');
      return v;
    };
    if (a === '--root') out.root = value();
    else if (a === '--ci') out.ci = true;
    else if (a === '--seat') out.seat = value();
    else if (a === '--key-file') out.keyFile = value();
    else if (a === '--key-sha256') out.keySha256 = value();
    else if (a === '--turn-start') out.turnStart = value();
    else if (a === '--help' || a === '-h') out.command = 'help';
    else throw new Error('unknown argument: ' + a);
  }
  if (!['check', 'boot', 'help'].includes(out.command)) throw new Error('unknown command: ' + out.command);
  return out;
}

function seatOf(root, opts, env) {
  let seat = opts.seat || env.EXO_SEAT || env.SEAT || '';
  if (!seat) {
    const lock = path.join(root, '.xray', 'upskill-lock.json');
    if (exists(lock)) {
      try { seat = readJson(lock).seat || ''; } catch { throw new Error('invalid .xray/upskill-lock.json'); }
    }
  }
  seat = String(seat).trim().toLowerCase();
  if (seat && !/^[a-z0-9_-]+$/.test(seat)) throw new Error('invalid seat name');
  return seat;
}

function locateKey(opts, seat, env) {
  if (opts.keyFile) return path.resolve(opts.keyFile);
  if (env.SEAT_KEY_FILE) return path.resolve(env.SEAT_KEY_FILE);
  if (seat && env.SEAT_KEYS_DIR) {
    const a = path.join(env.SEAT_KEYS_DIR, seat + '.key');
    const b = path.join(env.SEAT_KEYS_DIR, seat, seat + '.key');
    if (exists(a)) return a;
    if (exists(b)) return b;
    return a;
  }
  return '';
}

function verifyKey(root, opts, env, required) {
  const seat = seatOf(root, opts, env);
  const file = locateKey(opts, seat, env);
  if (!file) {
    if (required) {
      console.error('SUIT_BOOT FAIL: no seat key; set SEAT_KEYS_DIR and --seat, or pass --key-file');
      return false;
    }
    return true;
  }
  const r = checkSeatKey(file, opts.keySha256);
  if (!r.ok) {
    console.error('SUIT_KEY FAIL: ' + file + ': ' + r.error);
    return false;
  }
  if (required) console.log('SUIT_KEY PASS: 64 bytes sha256 ' + r.sha256);
  return true;
}

export function merkleArgs(root) {
  const docs = path.join(root, 'docs', 'merkle');
  if (exists(docs)) return ['--strict', '--repo', root];
  const own = path.join(root, 'house', 'exo', 'merkle', 'tree.json');
  if (exists(own)) return ['--strict', '--repo', root, '--tree', own, '--walks', path.join(root, 'house', 'exo', 'merkle', 'walks')];
  return ['--strict', '--repo', root];
}

async function check(root, opts) {
  const manifestPath = path.join(here, 'suit.json');
  const manifest = readJson(manifestPath);
  if (manifest.schema !== '0xray-suit-v5' || manifest.suit_version !== '5' ||
      !Array.isArray(manifest.gates) || JSON.stringify(manifest.gates) !== JSON.stringify(SUIT_GATES)) {
    throw new Error('invalid Suit v5 manifest; all compiled gates are required');
  }
  const ci = opts.ci || process.env.CI === 'true' || process.env.GITHUB_ACTIONS === 'true';
  const env = { ...process.env };
  if (ci) {
    // PR 6 Layer 2: CI runs deterministic gates and never uses seat credentials.
    for (const k of ['LIVE_URL', 'SEAT_KEY', 'SEAT_KEYS_DIR', 'SEAT_KEY_FILE', 'SEAT_KEYS', 'EXO_BOARD_STRICT']) delete env[k];
    env.EXO_BOARD_NO_DEFAULT_KEYS = '1';
  } else if (!verifyKey(root, opts, env, false)) {
    return 1;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'suit-v5-'));
  const receipts = path.join(tmp, 'beats.jsonl');
  env.EXO_BOARD_RECEIPT_FILE = receipts;
  let failed = false;
  const results = [];

  const run = (script, args) => {
    if (!fs.existsSync(script)) {
      console.error('missing compiled gate: ' + script);
      return false;
    }
    const r = spawnSync(process.execPath, [script, ...args], { cwd: root, env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    if (r.stdout) process.stdout.write(r.stdout);
    if (r.stderr) process.stderr.write(r.stderr);
    if (r.error) console.error(r.error.message);
    return r.status === 0;
  };
  const tool = (name) => path.join(tools, name);

  try {
    const { emitBoardBeat } = await import(pathToFileURL(tool('emit-board-beat.mjs')).href);
    const seat = seatOf(root, opts, env);
    if (seat) env.EXO_SEAT = seat;

    const writers = fs.existsSync(path.join(root, 'scripts', 'single-writer-boundaries.json'))
      ? path.join(root, 'scripts', 'single-writer-boundaries.json')
      : path.join(here, 'single-writer-boundaries.json');

    const steps = [
      ['merkle', () => run(tool('merkle-tree-check.mjs'), merkleArgs(root))],
      ['dag', () => run(tool('check-layer-dag.mjs'), ['--root', root])],
      ['burndown', () => run(tool('check-ratchet-burndown.mjs'), ['--root', root])],
      ['writers', () => run(tool('single-writer-ratchet.mjs'), ['--root', root, '--config', writers])],
      ['ui-contracts', () => run(tool('check-ui-contracts.mjs'), ['--root', root])],
      ['dist-boot', () => {
        const web = manifest.web;
        if (web || fs.existsSync(path.join(root, 'dist', 'index.html'))) {
          const args = ['--dist', web?.dist || 'dist'];
          if (web?.rootSelector) args.push('--root-selector', web.rootSelector);
          return run(tool('dist-boot-check.mjs'), args);
        }
        // A suit without a web bundle still verifies that every compiled gate loads and parses.
        const files = fs.readdirSync(tools).filter((f) => f.endsWith('.mjs') && !f.endsWith('.test.mjs')).map((f) => path.join(tools, f));
        files.push(fileURLToPath(import.meta.url));
        for (const f of files) {
          const r = spawnSync(process.execPath, ['--check', f], { cwd: root, env, encoding: 'utf8' });
          if (r.status !== 0) {
            console.error('SUIT_BUILD FAIL: ' + f + '\n' + (r.stderr || ''));
            return false;
          }
        }
        console.log('SUIT_BUILD PASS: ' + files.length + ' compiled suit tools parsed (no web bundle)');
        return true;
      }],
      ['exo-e2e', () => {
        const pw = ['playwright.config.ts', 'playwright.config.js', 'playwright.config.mjs', 'playwright.config.cjs']
          .some((f) => fs.existsSync(path.join(root, f)));
        if (Array.isArray(manifest.e2e) || pw) {
          return run(tool('run-exo-e2e.mjs'), Array.isArray(manifest.e2e) ? manifest.e2e.map(String) : []);
        }
        // No browser suite: verify the suit tree through the independent tree walker.
        const args = merkleArgs(root);
        const idx = args.indexOf('--tree');
        const trees = [];
        if (idx >= 0) trees.push(args[idx + 1]);
        else {
          const base = path.join(root, 'docs', 'merkle');
          if (fs.existsSync(path.join(base, 'tree.json'))) trees.push(path.join(base, 'tree.json'));
          else if (fs.existsSync(base)) {
            for (const d of fs.readdirSync(base).sort()) {
              const p = path.join(base, d, 'tree.json');
              if (fs.existsSync(p)) trees.push(p);
            }
          }
        }
        if (!trees.length) {
          console.error('SUIT_WALK FAIL: no Merkle tree');
          return false;
        }
        let ok = true;
        for (const t of trees) if (!run(tool('tree-tool.mjs'), ['check', t, '--repo', root])) ok = false;
        return ok;
      }],
    ];

    for (const [name, fn] of steps) {
      let ok = false;
      try { ok = Boolean(fn()); } catch (e) { console.error(String(e && e.message ? e.message : e)); }
      results.push({ name, ok });
      if (!ok) failed = true;
      console.log('SUIT_GATE ' + name + ': ' + (ok ? 'PASS' : 'FAIL'));
      // Each spine step records a PR 6 beat. Avoid duplicate live posts for tools that already emit.
      const recorded = fs.existsSync(receipts)
        ? fs.readFileSync(receipts, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return {}; } })
        : [];
      const already = recorded.some((r) => r.gate === name || (name === 'dag' && r.gate === 'dag'));
      if (!already) {
        const beat = await emitBoardBeat({ gate: name, status: ok ? 'pass' : 'fail', receiptFile: receipts, ...(seat ? { seat } : {}) }, env);
        if (!beat.ok && env.EXO_BOARD_STRICT === '1') failed = true;
      }
    }

    const boardArgs = ['--receipt-file', receipts, '--check-burndown', '--min-beats', '1'];
    for (const r of results) if (r.ok) boardArgs.push('--require-receipt', r.name);
    if (seat) boardArgs.push('--seat', seat);
    if (opts.turnStart) boardArgs.push('--check-turn-beat', '--turn-start', opts.turnStart);
    const boardOk = run(tool('check-board-and-reflection.mjs'), boardArgs);
    if (!boardOk) failed = true;
    console.log('SUIT_GATE board-reflection: ' + (boardOk ? 'PASS' : 'FAIL'));

    if (process.env.EXO_BOARD_RECEIPT_FILE && fs.existsSync(receipts)) {
      fs.mkdirSync(path.dirname(path.resolve(process.env.EXO_BOARD_RECEIPT_FILE)), { recursive: true });
      fs.appendFileSync(process.env.EXO_BOARD_RECEIPT_FILE, fs.readFileSync(receipts));
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log('SUIT_V5: ' + (failed ? 'FAIL' : 'PASS'));
  return failed ? 1 : 0;
}

async function main() {
  let opts;
  try { opts = parse(process.argv.slice(2)); }
  catch (e) {
    console.error('suit-gate: ' + e.message);
    return 2;
  }
  if (opts.command === 'help') {
    console.log('usage: suit-gate.mjs [check|boot] [--root <dir>] [--ci] [--seat <seat>] [--key-file <path>] [--key-sha256 <hex>] [--turn-start <ISO>]');
    return 0;
  }
  const root = path.resolve(opts.root || path.resolve(house, '..'));
  if (opts.command === 'boot') {
    if (!verifyKey(root, opts, process.env, true)) return 1;
    const r = spawnSync(process.execPath, [path.join(tools, 'merkle-tree-check.mjs'), ...merkleArgs(root)], { cwd: root, env: process.env, encoding: 'utf8' });
    if (r.stdout) process.stdout.write(r.stdout);
    if (r.stderr) process.stderr.write(r.stderr);
    return r.status === 0 ? 0 : 1;
  }
  return check(root, opts);
}

function isMain() {
  if (!process.argv[1]) return false;
  try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); }
  catch { return false; }
}
if (isMain()) {
  main().then((code) => { process.exitCode = code; }).catch((e) => {
    console.error('SUIT_V5: FAIL: ' + (e && e.message ? e.message : String(e)));
    process.exitCode = 1;
  });
}
