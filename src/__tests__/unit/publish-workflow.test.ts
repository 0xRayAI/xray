import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  shell?: string;
  'working-directory'?: string;
  with?: Record<string, string>;
  env?: Record<string, string>;
}
interface Job {
  if?: string;
  needs?: string | string[];
  steps: Step[];
  defaults?: { run?: { 'working-directory'?: string } };
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const require = createRequire(import.meta.url);
const yaml = require('js-yaml') as { load(source: string): unknown };
const workflow = yaml.load(readFileSync(path.join(repoRoot, '.github/workflows/publish.yml'), 'utf8')) as {
  on: { workflow_dispatch?: { inputs?: { package?: Record<string, unknown> } } | null };
  jobs: Record<string, Job>;
};
const token = '$' + '{{ secrets.NPM_TOKEN }}';

function job(name: string): Job {
  const found = workflow.jobs[name];
  expect(found, 'missing job ' + name).toBeDefined();
  return found!;
}

function cwd(j: Job, s: Step): string {
  return s['working-directory'] ?? j.defaults?.run?.['working-directory'] ?? '.';
}

// Evaluate the job conditions and GitHub's default skipped-dependency behavior.
function selectedJobs(inputs: Record<string, string>): string[] {
  const results = new Map<string, boolean>();
  function runs(name: string): boolean {
    if (results.has(name)) return results.get(name)!;
    const j = job(name);
    const needs = j.needs ? (Array.isArray(j.needs) ? j.needs : [j.needs]) : [];
    let result = needs.every(runs);
    if (j.if) {
      const expression = j.if.replace(/^\$\{\{\s*/, '').replace(/\s*\}\}$/, '');
      const evaluate = new Function('inputs', 'return (' + expression + ');') as (i: Record<string, string>) => unknown;
      result = result && Boolean(evaluate(inputs));
    }
    results.set(name, result);
    return result;
  }
  return Object.keys(workflow.jobs).filter(runs);
}

const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

describe('publish.yml package selection (#1498)', () => {
  it('offers a backward-compatible package choice defaulting to 0xray', () => {
    const input = workflow.on.workflow_dispatch?.inputs?.package;
    expect(input).toMatchObject({
      type: 'choice',
      default: '0xray',
      required: false,
      options: ['0xray', 'grok-bot', 'both'],
    });
  });

  it.each([
    ['no inputs', {}, ['preflight-checks', 'publish']],
    ['empty input', { package: '' }, ['preflight-checks', 'publish']],
    ['0xray', { package: '0xray' }, ['preflight-checks', 'publish']],
    ['grok-bot', { package: 'grok-bot' }, ['publish-grok-bot']],
    ['both', { package: 'both' }, ['preflight-checks', 'publish', 'publish-grok-bot']],
    ['unknown', { package: 'other' }, []],
  ] as [string, Record<string, string>, string[]][])('selects the right jobs for %s', (_label, inputs, expected) => {
    expect(selectedJobs(inputs)).toEqual(expected);
  });

  it('preserves root preflight and publishes 0xray to the public npm registry', () => {
    const preflight = job('preflight-checks');
    expect(preflight.steps.map(s => s.run).filter(Boolean)).toEqual(expect.arrayContaining([
      'npm ci --ignore-scripts',
      'npm run build',
      'node scripts/foundry/validate-release-docs.mjs',
      'node scripts/foundry/docs-build.mjs',
    ]));
    const root = job('publish');
    expect(root.needs).toBe('preflight-checks');
    expect(root.steps.find(s => s.uses?.startsWith('actions/setup-node@'))?.with?.['registry-url'])
      .toBe('https://registry.npmjs.org');
    const publish = root.steps.find(s => s.run?.includes('npm publish'));
    expect(publish?.run).toBe('npm publish --access public');
    expect(publish?.env?.NODE_AUTH_TOKEN).toBe(token);
    expect(cwd(root, publish!)).toBe('.');
  });

  it('installs, tests, and packs grok-bot before publishing it with NPM_TOKEN', () => {
    const grok = job('publish-grok-bot');
    const steps = grok.steps;
    const rootInstall = steps.findIndex(s => /^npm ci(?: --ignore-scripts)?$/.test(s.run ?? '') && cwd(grok, s) === '.');
    const grokInstall = steps.findIndex(s => /^npm ci(?: --ignore-scripts)?$/.test(s.run ?? '') && cwd(grok, s) === 'grok-bot');
    const tests = steps.findIndex(s => s.run === 'npm run test:grok-bot' && cwd(grok, s) === '.');
    const pack = steps.findIndex(s => s.run === 'npm pack --dry-run' && cwd(grok, s) === 'grok-bot');
    const publish = steps.findIndex(s => s.run?.includes('npm publish'));
    for (const index of [rootInstall, grokInstall, tests, pack, publish]) expect(index).toBeGreaterThanOrEqual(0);
    expect(rootInstall).toBeLessThan(tests);
    expect(grokInstall).toBeLessThan(tests);
    expect(tests).toBeLessThan(pack);
    expect(pack).toBeLessThan(publish);

    const step = steps[publish]!;
    expect(cwd(grok, step)).toBe('grok-bot');
    expect(step.env?.NODE_AUTH_TOKEN).toBe(token);
    expect(step.run).toContain('npm publish --access public');
    expect(steps.find(s => s.uses?.startsWith('actions/setup-node@'))?.with?.['registry-url'])
      .toBe('https://registry.npmjs.org');
    expect(steps.filter(s => JSON.stringify(s).includes('secrets.NPM_TOKEN'))).toEqual([step]);
    for (const s of steps.slice(0, publish)) expect(s.if).toBeUndefined();
  });

  function runPublish(mode: 'missing' | 'published' | 'registry-error' | 'publish-error', name = '@0xray/grok-bot') {
    const grok = job('publish-grok-bot');
    const step = grok.steps.find(s => s.run?.includes('npm publish'))!;
    const dir = mkdtempSync(path.join(tmpdir(), 'publish-workflow-'));
    dirs.push(dir);
    const bin = path.join(dir, 'bin');
    const pkgDir = path.join(dir, 'grok-bot');
    mkdirSync(bin);
    mkdirSync(pkgDir);
    writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ name, version: '1.2.3' }));
    const log = path.join(dir, 'npm.log');
    const fake = path.join(bin, 'npm');
    writeFileSync(fake, '#!' + process.execPath + '\n' + `
const fs = require('fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args, cwd: process.cwd() }) + String.fromCharCode(10));
const mode = process.env.FAKE_MODE;
if (args[0] === 'view') {
  if (mode === 'missing' || mode === 'publish-error') {
    console.log(JSON.stringify({ error: { code: 'E404', summary: 'No match found' } }));
    process.exit(1);
  }
  if (mode === 'registry-error') {
    console.log(JSON.stringify({ error: { code: 'E503', summary: 'Service unavailable' } }));
    process.exit(1);
  }
  console.log(JSON.stringify('1.2.3'));
} else if (args[0] === 'publish') {
  process.exit(mode === 'publish-error' ? 1 : 0);
} else {
  process.exit(2);
}
`);
    chmodSync(fake, 0o755);
    const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', step.run!], {
      cwd: path.join(dir, cwd(grok, step)),
      encoding: 'utf8',
      env: {
        PATH: bin + path.delimiter + path.dirname(process.execPath) + path.delimiter + '/usr/bin:/bin',
        HOME: dir,
        TMPDIR: dir,
        FAKE_LOG: log,
        FAKE_MODE: mode,
      },
    });
    const calls = existsSync(log)
      ? readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line) as { args: string[]; cwd: string })
      : [];
    return { result, calls, pkgDir };
  }

  it('publishes an unpublished grok-bot version from grok-bot/', () => {
    const { result, calls, pkgDir } = runPublish('missing');
    expect(result.status, result.stderr).toBe(0);
    expect(calls[0]?.args.slice(0, 3)).toEqual(['view', '@0xray/grok-bot@1.2.3', 'version']);
    expect(calls.filter(c => c.args[0] === 'publish')).toEqual([
      { args: ['publish', '--access', 'public'], cwd: pkgDir },
    ]);
  });

  it('skips a grok-bot version that is already published', () => {
    const { result, calls } = runPublish('published');
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('already on npm');
    expect(calls.some(c => c.args[0] === 'publish')).toBe(false);
  });

  it('fails without publishing when the registry lookup fails', () => {
    const { result, calls } = runPublish('registry-error');
    expect(result.status).not.toBe(0);
    expect(calls.some(c => c.args[0] === 'publish')).toBe(false);
  });

  it('fails when npm publish fails', () => {
    const { result, calls } = runPublish('publish-error');
    expect(result.status).not.toBe(0);
    expect(calls.some(c => c.args[0] === 'publish')).toBe(true);
  });

  it('refuses to publish a different package from grok-bot/', () => {
    const { result, calls } = runPublish('missing', '0xray');
    expect(result.status).not.toBe(0);
    expect(calls).toEqual([]);
  });
});
