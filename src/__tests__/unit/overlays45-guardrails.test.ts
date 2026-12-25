import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

// Overlays 4 & 5 (#1466): headless dist boot check, zero-skip Playwright gate, persisted legacy-state
// migration template, tiered Merkle receipts, and the Playwright hand-walk template (3-layer boundary
// proof, no soft-pass timeout fallbacks, Entry Point x Variant x Lifecycle matrix).
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const kit = path.join(repoRoot, 'grok-bot/templates/house/kits/tree-walker-kit');
const bootTool = path.join(kit, 'tools/dist-boot-check.mjs');
const e2eTool = path.join(kit, 'tools/run-exo-e2e.mjs');
const treeTool = path.join(kit, 'tools/tree-tool.mjs');
const migrationTemplate = path.join(kit, 'templates/legacy-state-migration.template.test.ts');
const handWalkTemplate = path.join(kit, 'templates/exo-hand-walk.template.spec.ts');

const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

function tmp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'overlays45-'));
  dirs.push(dir);
  return dir;
}

function write(dir: string, rel: string, body: string): string {
  const p = path.join(dir, rel);
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, body);
  return p;
}

function node(args: string[], cwd = repoRoot, env: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', env: { ...process.env, ...env } });
  return { status: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') };
}

const missing = (p: string) => 'missing ' + path.relative(repoRoot, p);

// A fake Playwright module: serves a scripted boot observation without launching a browser.
function fakePlaywright(dir: string, obs: { rootLen: number; pageErrors?: string[]; throwOnGoto?: boolean }): string {
  const mod = path.join(dir, 'fake-playwright.mjs');
  writeFileSync(mod, `
const obs = ${JSON.stringify(obs)};
export const chromium = {
  async launch() {
    return {
      async newPage() {
        const handlers = {};
        return {
          on(ev, fn) { (handlers[ev] ||= []).push(fn); },
          async goto() {
            if (obs.throwOnGoto) throw new Error('net::ERR_CONNECTION_REFUSED');
            for (const e of obs.pageErrors || []) for (const fn of handlers.pageerror || []) fn(new Error(e));
          },
          async waitForTimeout() {},
          async evaluate() { return obs.rootLen; },
        };
      },
      async close() {},
    };
  },
};
`);
  return mod;
}

function distFixture(html: string | null): string {
  const dir = tmp();
  if (html !== null) write(dir, 'dist/index.html', html);
  else mkdirSync(path.join(dir, 'dist'), { recursive: true });
  return dir;
}

const VALID_HTML = '<!doctype html><html><body><div id="root">' + '<p>rendered app shell</p>'.repeat(60) + '</div></body></html>';

describe('Overlay 4: dist boot check', () => {
  it('fails RED when dist/index.html is missing', () => {
    if (!existsSync(bootTool)) throw new Error(missing(bootTool));
    const dir = distFixture(null);
    const r = node([bootTool, '--dist', 'dist', '--playwright', fakePlaywright(dir, { rootLen: 5000 })], dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/DIST_BOOT_CHECK: FAIL/);
    expect(r.out).toMatch(/dist\/index\.html missing/);
  });

  it('fails RED on a pageerror during boot', () => {
    if (!existsSync(bootTool)) throw new Error(missing(bootTool));
    const dir = distFixture(VALID_HTML);
    const r = node([bootTool, '--dist', 'dist', '--playwright', fakePlaywright(dir, { rootLen: 5000, pageErrors: ['boom in boot'] })], dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/DIST_BOOT_CHECK: FAIL/);
    expect(r.out).toMatch(/pageerror/);
  });

  it('fails RED on an empty root', () => {
    if (!existsSync(bootTool)) throw new Error(missing(bootTool));
    const dir = distFixture('<!doctype html><html><body><div id="root"></div></body></html>');
    const r = node([bootTool, '--dist', 'dist', '--playwright', fakePlaywright(dir, { rootLen: 0 })], dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/DIST_BOOT_CHECK: FAIL/);
    expect(r.out).toMatch(/root/);
  });

  it('fails RED when the page never loads', () => {
    if (!existsSync(bootTool)) throw new Error(missing(bootTool));
    const dir = distFixture(VALID_HTML);
    const r = node([bootTool, '--dist', 'dist', '--playwright', fakePlaywright(dir, { rootLen: 5000, throwOnGoto: true })], dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/DIST_BOOT_CHECK: FAIL/);
  });

  it('passes GREEN on a valid compiled bundle', () => {
    if (!existsSync(bootTool)) throw new Error(missing(bootTool));
    const dir = distFixture(VALID_HTML);
    const r = node([bootTool, '--dist', 'dist', '--playwright', fakePlaywright(dir, { rootLen: 5000 })], dir);
    expect(r.out).toMatch(/DIST_BOOT_CHECK: PASS/);
    expect(r.status).toBe(0);
  });

  // Critic non-blocking note on #1472: a malformed --min-root-len must be a usage error (exit 2),
  // never NaN / a negative bound that silently skips the empty-root check.
  it.each(['abc', '-1', 'NaN', '1.5', 'Infinity', '', '1abc'])('rejects a malformed --min-root-len %j with exit 2', (bad) => {
    if (!existsSync(bootTool)) throw new Error(missing(bootTool));
    const dir = distFixture('<!doctype html><html><body><div id="root"></div></body></html>');
    const r = node([bootTool, '--dist', 'dist', '--min-root-len', bad, '--playwright', fakePlaywright(dir, { rootLen: 0 })], dir);
    expect(r.status).toBe(2);
    expect(r.out).toMatch(/--min-root-len/);
    expect(r.out).not.toMatch(/DIST_BOOT_CHECK: PASS/);
  });

  it('rejects --min-root-len with a missing value with exit 2', () => {
    if (!existsSync(bootTool)) throw new Error(missing(bootTool));
    const dir = distFixture(VALID_HTML);
    const r = node([bootTool, '--dist', 'dist', '--playwright', fakePlaywright(dir, { rootLen: 5000 }), '--min-root-len'], dir);
    expect(r.status).toBe(2);
    expect(r.out).toMatch(/--min-root-len/);
  });

  it('still accepts a valid --min-root-len and keeps the empty-root check', () => {
    if (!existsSync(bootTool)) throw new Error(missing(bootTool));
    const dir = distFixture(VALID_HTML);
    const ok = node([bootTool, '--dist', 'dist', '--min-root-len', '10', '--playwright', fakePlaywright(dir, { rootLen: 5000 })], dir);
    expect(ok.out).toMatch(/DIST_BOOT_CHECK: PASS/);
    expect(ok.status).toBe(0);
    const empty = node([bootTool, '--dist', 'dist', '--min-root-len', '1', '--playwright', fakePlaywright(dir, { rootLen: 0 })], dir);
    expect(empty.status).toBe(1);
    expect(empty.out).toMatch(/DIST_BOOT_CHECK: FAIL/);
  });

  it('ships a repo wrapper that delegates to the kit tool', () => {
    const wrapper = path.join(repoRoot, 'scripts/dist-boot-check.mjs');
    if (!existsSync(wrapper)) throw new Error(missing(wrapper));
    expect(readFileSync(wrapper, 'utf8')).toContain('tree-walker-kit/tools/dist-boot-check.mjs');
  });
});

// A fake Playwright CLI: writes the JSON report named by --reporter=json to stdout and exits with a code.
function fakePlaywrightCli(dir: string, report: unknown, exitCode: number, raw?: string): string {
  const bin = path.join(dir, 'fake-playwright-cli.mjs');
  const payload = raw ?? JSON.stringify(report);
  writeFileSync(bin, `process.stdout.write(${JSON.stringify('Running 4 tests\\n' + payload)}); process.exit(${exitCode});\n`);
  return bin;
}

const spec = (title: string, status: string) => ({ title, specs: [{ title, tests: [{ status, results: [{ status }] }] }] });

describe('Overlay 5: zero-skip Playwright gate (run-exo-e2e)', () => {
  const runGate = (report: unknown, exitCode: number, raw?: string) => {
    if (!existsSync(e2eTool)) throw new Error(missing(e2eTool));
    const dir = tmp();
    const bin = fakePlaywrightCli(dir, report, exitCode, raw);
    return node([e2eTool, 'e2e/hand-walk.spec.ts'], dir, { EXO_E2E_PLAYWRIGHT_CMD: JSON.stringify([process.execPath, bin]) });
  };

  it('fails RED with EXO_E2E_GATE_BLOCK when skipped > 0', () => {
    const r = runGate({ stats: { expected: 1, skipped: 3, unexpected: 0, flaky: 0 }, suites: [spec('guarded flow', 'skipped')] }, 0);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/EXO_E2E_GATE_BLOCK: 3 skipped/);
  });

  it('fails RED with EXO_E2E_GATE_BLOCK when expected === 0 (nothing ran)', () => {
    const r = runGate({ stats: { expected: 0, skipped: 0, unexpected: 0, flaky: 0 }, suites: [] }, 0);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/EXO_E2E_GATE_BLOCK/);
    expect(r.out).toMatch(/expected=0|nothing ran/);
  });

  it('fails RED with EXO_E2E_GATE_BLOCK when unexpected > 0', () => {
    const r = runGate({ stats: { expected: 3, skipped: 0, unexpected: 1, flaky: 0 }, suites: [spec('broken flow', 'failed')] }, 1);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/EXO_E2E_GATE_BLOCK/);
  });

  it('fails RED with EXO_E2E_GATE_BLOCK when flaky > 0', () => {
    const r = runGate({ stats: { expected: 4, skipped: 0, unexpected: 0, flaky: 1 }, suites: [spec('flaky flow', 'flaky')] }, 0);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/EXO_E2E_GATE_BLOCK/);
  });

  it('fails RED with EXO_E2E_GATE_BLOCK when the JSON report cannot be parsed', () => {
    const r = runGate(null, 0, 'not json at all');
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/EXO_E2E_GATE_BLOCK/);
    expect(r.out).toMatch(/could not parse/);
  });

  it('fails RED when Playwright itself exits non-zero even if stats look clean', () => {
    const r = runGate({ stats: { expected: 4, skipped: 0, unexpected: 0, flaky: 0 }, suites: [] }, 1);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/EXO_E2E_GATE_BLOCK/);
  });

  it('passes GREEN when expected > 0 and skipped/unexpected/flaky === 0', () => {
    const r = runGate({ stats: { expected: 4, skipped: 0, unexpected: 0, flaky: 0 }, suites: [spec('primary flow', 'passed')] }, 0);
    expect(r.out).toMatch(/EXO_E2E_GATE: passed=4 failed=0 skipped=0 flaky=0/);
    expect(r.out).not.toMatch(/EXO_E2E_GATE_BLOCK/);
    expect(r.status).toBe(0);
  });

  it('ships a repo wrapper that delegates to the kit tool', () => {
    const wrapper = path.join(repoRoot, 'scripts/run-exo-e2e.mjs');
    if (!existsSync(wrapper)) throw new Error(missing(wrapper));
    expect(readFileSync(wrapper, 'utf8')).toContain('tree-walker-kit/tools/run-exo-e2e.mjs');
  });
});

describe('Overlay 5: persisted legacy-state migration template', () => {
  async function loadTemplate(): Promise<any> {
    if (!existsSync(migrationTemplate)) throw new Error(missing(migrationTemplate));
    return import(pathToFileURL(migrationTemplate).href);
  }

  const memoryStorage = (initial: Record<string, string> = {}) => {
    const m = new Map(Object.entries(initial));
    return {
      getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
      setItem: (k: string, v: string) => { m.set(k, v); },
      removeItem: (k: string) => { m.delete(k); },
      dump: () => Object.fromEntries(m),
    };
  };

  it('passes when a prior-release snapshot migrates cleanly', async () => {
    const t = await loadTemplate();
    const key = t.STORAGE_KEY;
    const storage = memoryStorage({ [key]: JSON.stringify({ version: 1, state: { activeItemId: 'legacy-123', deprecatedReviewFlag: true } }) });
    const next = t.rehydrateAppStore(storage);
    expect(next.activeItemId).toBe('legacy-123');
    expect(next.deprecatedReviewFlag).toBeUndefined();
    expect(next.selectedView).toBe('default');
    expect(() => t.assertMigratedSnapshot(next)).not.toThrow();
  });

  it('catches a regression that revives a deprecated flag or drops a required field', async () => {
    const t = await loadTemplate();
    expect(() => t.assertMigratedSnapshot({ activeItemId: 'legacy-123', deprecatedReviewFlag: true, selectedView: 'default' })).toThrow(/deprecatedReviewFlag/);
    expect(() => t.assertMigratedSnapshot({ activeItemId: 'legacy-123' })).toThrow(/selectedView/);
  });

  it('recovers cleanly from corrupt JSON without crashing boot', async () => {
    const t = await loadTemplate();
    const storage = memoryStorage({ [t.STORAGE_KEY]: '{not-valid-json' });
    let next: any;
    expect(() => { next = t.rehydrateAppStore(storage); }).not.toThrow();
    expect(next.selectedView).toBe('default');
    expect(storage.getItem(t.STORAGE_KEY)).toBeNull();
  });
});

describe('Overlay 5: tiered Merkle receipts (requiredTier)', () => {
  const proofFile = 'src/__tests__/unit/overlays45-guardrails.test.ts';
  const leaf = (id: string, gate: string, tier: string) => ({
    id, scenario: id + ' scenario', expected: 'rule: sample', gate, covered: true,
    proof: [{ tier, test: proofFile + '::tiered Merkle receipts' }],
  });
  const tree = (leaves: unknown[]) => ({
    meta: { name: 'tier fixture', root: '' },
    components: [{
      id: 'C1', name: 'Row review',
      choices: [{
        id: 'C1-A', name: 'Review row', rule: 'R-SAMPLE',
        usecases: { main: 'User opens a review row.', alt: ['User opens the row on mobile.'] },
        leaves: (leaves as any[]).map((l) => ({ path: 'F > review row > ' + l.id, ...l })),
      }],
    }],
  });
  const check = (leaves: unknown[]) => {
    const dir = tmp();
    const p = write(dir, 'tree.json', JSON.stringify(tree(leaves), null, 1));
    node([treeTool, 'check', p, '--write'], dir);
    return node([treeTool, 'check', p, '--repo', repoRoot], dir);
  };

  it('fails RED when a UI/UX leaf (live-walk) is covered by a unit-only proof', () => {
    const r = check([leaf('UI-1', 'live-walk', 'unit')]);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/leaf UI-1 is marked covered by a unit proof but its gate requires live-walk/);
  });

  it('fails RED when an Error/Warning leaf (e2e) is covered by a unit-only proof', () => {
    const r = check([leaf('ERR-1', 'e2e', 'unit')]);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/leaf ERR-1 is marked covered by a unit proof but its gate requires e2e/);
  });

  it('passes GREEN when UI/UX and Error/Warning leaves carry live-walk / e2e proofs', () => {
    const r = check([leaf('UI-1', 'live-walk', 'live-walk'), leaf('ERR-1', 'e2e', 'e2e')]);
    expect(r.out).not.toMatch(/gate requires/);
    expect(r.status).toBe(0);
  });
});

describe('Overlay 5: Playwright hand-walk template depth', () => {
  const src = () => {
    if (!existsSync(handWalkTemplate)) throw new Error(missing(handWalkTemplate));
    return readFileSync(handWalkTemplate, 'utf8');
  };

  it('enforces the 3-layer boundary proof: UI, live API/persistence, final generated artifact', () => {
    const s = src();
    expect(s).toMatch(/Layer 1[^\n]*UI/);
    expect(s).toMatch(/Layer 2[^\n]*(API|persistence)/);
    expect(s).toMatch(/Layer 3[^\n]*artifact/);
    expect(s).toMatch(/pageerror/);
  });

  it('enumerates the Entry Point x Variant x Lifecycle matrix', () => {
    const s = src();
    expect(s).toMatch(/ENTRY_POINTS/);
    expect(s).toMatch(/VARIANTS/);
    expect(s).toMatch(/LIFECYCLES/);
    expect(s).toMatch(/for \(const entryPoint of ENTRY_POINTS\)/);
    expect(s).toMatch(/for \(const variant of VARIANTS\)/);
    expect(s).toMatch(/for \(const lifecycle of LIFECYCLES\)/);
    expect(s).toMatch(/requiredTier: "live-walk"/);
  });

  it('bans soft-pass timeout fallbacks: a timeout fails loudly instead of returning PASS', async () => {
    const s = src();
    expect(s).not.toMatch(/catch\s*(\([^)]*\))?\s*\{\s*(\/\/[^\n]*\n\s*)*return\s+(true|\{|\w+\.?(PASS|pass))/);
    expect(s).not.toMatch(/soft[- ]pass(es|ed)?\s*(=|:)?\s*(true|ok)/i);
    const t: any = await import(pathToFileURL(handWalkTemplate).href);
    await expect(t.pollUntilComplete(async () => null, { timeoutMs: 60, intervalMs: 10, label: 'final artifact' }))
      .rejects.toThrow(/final artifact.*did not complete|timeout/i);
    await expect(t.pollUntilComplete(async () => ({ status: 200, bytes: 12 }), { timeoutMs: 200, intervalMs: 10, label: 'final artifact' }))
      .resolves.toEqual({ status: 200, bytes: 12 });
    expect(() => t.assertFinalArtifact({ status: 200, bytes: 0 })).toThrow(/bytes/);
    expect(() => t.assertFinalArtifact({ status: 500, bytes: 10 })).toThrow(/200/);
    expect(() => t.assertFinalArtifact({ status: 200, bytes: 10 })).not.toThrow();
  });
});

describe('Overlays 4 & 5: wiring and skill', () => {
  it('wires check:dist-boot and test:exo-e2e in package.json and the guardrail test in Quality Checks', () => {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    expect(pkg.scripts['check:dist-boot']).toBe('node scripts/dist-boot-check.mjs');
    expect(pkg.scripts['test:exo-e2e']).toBe('node scripts/run-exo-e2e.mjs');
    const ci = readFileSync(path.join(repoRoot, '.github/workflows/mill-ci.yml'), 'utf8');
    expect(ci).toContain('src/__tests__/unit/overlays45-guardrails.test.ts');
  });

  it('runs Overlay 4 check:dist-boot in the Build job after npm run build', () => {
    const ci = readFileSync(path.join(repoRoot, '.github/workflows/mill-ci.yml'), 'utf8');
    const buildJob = ci.split(/\n  build:\n/)[1]?.split(/\n  [a-z0-9-]+:\n/)[0] ?? '';
    expect(buildJob).toContain('npm run build');
    const buildAt = buildJob.indexOf('npm run build');
    const bootAt = buildJob.indexOf('npm run check:dist-boot');
    expect(bootAt).toBeGreaterThan(buildAt);
    // The package build copies public/* to dist/public; dist/index.html is not emitted.
    expect(buildJob).toContain('--dist dist/public');
    expect(buildJob).toMatch(/npx playwright install[^\n]*chromium/);
  });

  it('documents the Overlay 5 depth upgrade in the eXo Merkle discipline skill', () => {
    const s = readFileSync(path.join(repoRoot, 'grok-bot/skills/0xray-exo-merkle-discipline/SKILL.md'), 'utf8');
    expect(s).toMatch(/run-exo-e2e\.mjs/);
    expect(s).toMatch(/soft-pass timeout fallback/i);
    expect(s).toMatch(/Entry Point x Variant x Lifecycle/);
    expect(s).toMatch(/3-layer boundary proof/i);
  });
});
