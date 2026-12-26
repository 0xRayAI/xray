'use strict';
// `grok-bot bifrost init [--check] [...]`: the board's seat-route setup, shipped in the npm kit (#1050).
// Runs house/live/tools/bifrost-init (packed as lib/bifrost-init.py). The feed dir defaults to ./collector,
// the layout of a 0xRayAI/bifrost clone; BIFROST_FEED or --routing-dir / --nodes override it.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function initScript(kitRoot) {
  // Prefer the checkout copy. prepack writes lib/bifrost-init.py and postpack
  // removes it, so a parallel test must not launch that temporary file.
  const repo = path.join(kitRoot, '..', 'house', 'live', 'tools', 'bifrost-init');
  if (fs.existsSync(repo)) return repo;
  const packed = path.join(kitRoot, 'lib', 'bifrost-init.py');
  return fs.existsSync(packed) ? packed : null;
}

const VALUE_FLAGS = new Set(['--seats', '--no-wake', '--routing-dir', '--nodes', '--logins']);

function helpRequested(argv) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') return true;
    if (VALUE_FLAGS.has(arg) && i + 1 < argv.length && !argv[i + 1].startsWith('--')) i += 1;
  }
  return false;
}

function runBifrostCli(argv, io = {}) {
  const stderr = io.stderr || process.stderr;
  if (helpRequested(argv)) {
    const stdout = io.stdout || process.stdout;
    const options = '[--check] [--table] [--seats a,b] [--no-wake a,b] [--logins a=login,...] [--routing-dir <dir>] [--nodes <file>] [--no-resolve] [--yes]';
    if (argv.includes('init')) {
      stdout.write('usage: grok-bot bifrost init ' + options + '\n');
    } else {
      stdout.write('usage: grok-bot bifrost <command>\n  grok-bot bifrost init ' + options + '\n');
    }
    return 0;
  }
  const kitRoot = io.kitRoot || path.resolve(__dirname, '..');
  if (argv[0] !== 'init') {
    stderr.write('usage: grok-bot bifrost init [--check] [--seats a,b] [--logins a=login,...] [--yes]\n');
    return 2;
  }
  const script = initScript(kitRoot);
  if (!script) {
    stderr.write('bifrost init is missing from this kit (lib/bifrost-init.py)\n');
    return 1;
  }
  const env = { ...process.env };
  if (!env.BIFROST_FEED) env.BIFROST_FEED = path.resolve(io.cwd || process.cwd(), 'collector');
  const py = env.PYTHON || 'python3';
  const r = spawnSync(py, [script, ...argv.slice(1)], { stdio: io.stdio || 'inherit', env, cwd: io.cwd });
  if (r.error) {
    stderr.write(`bifrost init needs ${py} on PATH (${r.error.code || r.error.message})\n`);
    return 1;
  }
  return r.status === null ? 1 : r.status;
}

module.exports = { runBifrostCli };
