'use strict';
// Thin wrapper: the shared hotpack engine lives in scripts/node/hotpack.cjs.
// prepack copies that same file into lib/ for the standalone @0xray/grok-bot package.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function resolveHotpack(kitRoot = path.resolve(__dirname, '..')) {
  const parent = path.resolve(kitRoot, '..');
  const repo = path.join(parent, 'scripts', 'node', 'hotpack.cjs');
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(parent, 'package.json'), 'utf8'));
    if (pkg.name === '0xray' && fs.existsSync(repo)) return repo;
  } catch {
    // Standalone installation: use the copy shipped by prepack.
  }
  const packed = path.join(kitRoot, 'lib', 'hotpack.cjs');
  if (fs.existsSync(packed)) return packed;
  const installed = path.join(process.cwd(), 'node_modules', '0xray', 'scripts', 'node', 'hotpack.cjs');
  return fs.existsSync(installed) ? installed : null;
}

function runHotpackCli(argv) {
  const script = resolveHotpack();
  if (!script) {
    process.stderr.write('grok-bot hotpack: FAIL: shared hotpack engine is missing\n');
    return 1;
  }
  const result = spawnSync(process.execPath, [script, ...argv], { stdio: 'inherit', cwd: process.cwd() });
  if (result.error) process.stderr.write('grok-bot hotpack: FAIL: ' + result.error.message + '\n');
  return result.status === null ? 1 : result.status;
}

module.exports = { resolveHotpack, runHotpackCli };
