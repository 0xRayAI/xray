#!/usr/bin/env node
// run-exo-e2e.mjs: Overlay 5 zero-skip Playwright gate (#1466). Node 18+, no dependencies.
//
//   node run-exo-e2e.mjs <playwright test args...>
//
// Playwright exits 0 when feature-flag or env guards skip tests ("1 passed, 3 skipped"), which makes
// a required eXo E2E run look green. This gate runs Playwright with --reporter=json and exits 1
// (printing EXO_E2E_GATE_BLOCK) when:
//   - Playwright exited non-zero,
//   - expected === 0 (nothing ran),
//   - skipped > 0 (silent skip loophole),
//   - unexpected > 0 or flaky > 0,
//   - the JSON report cannot be parsed.
// EXO_E2E_PLAYWRIGHT_CMD overrides the Playwright command as a JSON argv array (tests inject a stub).
import { spawnSync } from 'node:child_process';
import { emitBoardBeat } from './emit-board-beat.mjs';

const args = process.argv.slice(2);
if (args.length === 0) {
  process.stderr.write('Usage: node run-exo-e2e.mjs <playwright test args...>\n');
  process.exit(2);
}

let cmd = ['npx', 'playwright', 'test'];
if (process.env.EXO_E2E_PLAYWRIGHT_CMD) {
  try { cmd = JSON.parse(process.env.EXO_E2E_PLAYWRIGHT_CMD); } catch { cmd = null; }
  if (!Array.isArray(cmd) || cmd.length === 0) {
    process.stderr.write('EXO_E2E_GATE_BLOCK: EXO_E2E_PLAYWRIGHT_CMD must be a non-empty JSON argv array\n');
    process.exit(1);
  }
}

const res = spawnSync(cmd[0], [...cmd.slice(1), ...args, '--reporter=json'], {
  encoding: 'utf8',
  maxBuffer: 50 * 1024 * 1024,
});

const block = async (reason) => {
  process.stderr.write('EXO_E2E_GATE_BLOCK: ' + reason + '\n');
  await emitBoardBeat({ gate: 'exo-e2e', status: 'fail' }).catch(() => {});
  process.exit(1);
};

let report = null;
try {
  const out = res.stdout || '';
  const start = out.indexOf('{');
  if (start >= 0) report = JSON.parse(out.slice(start));
} catch { report = null; }

if (res.error) await block('could not start Playwright: ' + String(res.error.message ?? res.error));
if (!report || !report.stats) {
  process.stderr.write(res.stdout || '');
  process.stderr.write(res.stderr || '');
  await block('could not parse Playwright JSON report');
}

const { expected = 0, skipped = 0, unexpected = 0, flaky = 0 } = report.stats;
const failures = [];
function collectSpecs(suite, prefix = '') {
  const title = prefix ? prefix + ' > ' + suite.title : suite.title;
  for (const spec of suite.specs || []) {
    for (const t of spec.tests || []) {
      const last = t.results?.[t.results.length - 1];
      const status = last?.status || t.status;
      if (status !== 'passed' && status !== 'expected') {
        const msg = last?.error?.message?.split('\n').slice(0, 4).join(' | ') || '';
        failures.push('[' + status + '] ' + title + ' > ' + spec.title + (msg ? ' :: ' + msg : ''));
      }
      for (const line of last?.stdout || []) {
        if (line.text) process.stdout.write(line.text);
      }
    }
  }
  for (const child of suite.suites || []) collectSpecs(child, title);
}
for (const s of report.suites || []) collectSpecs(s);

process.stdout.write('EXO_E2E_GATE: passed=' + expected + ' failed=' + unexpected + ' skipped=' + skipped + ' flaky=' + flaky + '\n');
for (const f of failures) process.stderr.write('  FAIL: ' + f + '\n');

const reasons = [];
if (skipped > 0) reasons.push(skipped + ' skipped test(s) forbidden by Overlay 5 zero-skip rule');
if (expected === 0) reasons.push('expected=0 (nothing ran)');
if (unexpected > 0) reasons.push(unexpected + ' unexpected failure(s)');
if (flaky > 0) reasons.push(flaky + ' flaky test(s)');
if (res.status !== 0) reasons.push('Playwright exited ' + (res.status === null ? 'on signal ' + res.signal : res.status));
if (reasons.length) await block(reasons.join('; '));
await emitBoardBeat({ gate: 'exo-e2e', status: 'pass' }).catch(() => {});
process.exit(0);
