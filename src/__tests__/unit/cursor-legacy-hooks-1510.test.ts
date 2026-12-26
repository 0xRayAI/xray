import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync,
  readFileSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { CONSUMER_WEAR_PATHS, VALIDATE_PACK_PATHS, collectValidateReport } from '../../cli/commands/validate.js';

const require = createRequire(import.meta.url);
const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const bridgePath = path.join(repoRoot, 'scripts/node/install-bridges.cjs');
const bridges = require(bridgePath) as {
  wearCursorHooks: (target: string, pkg: string, log?: () => void, opts?: { suit?: boolean }) => string | null;
};

type Entry = { command: string; failClosed?: boolean; timeout?: number; matcher?: string };
type Doc = { version: number; hooks: Record<string, Entry[]>; [key: string]: unknown };

const EVENTS: Array<[string, string, string]> = [
  ['preToolUse', 'pre-tool-use.js', 'pre-tool-use.sh'],
  ['preCompact', 'pre-compact.js', 'pre-compact.sh'],
  ['afterFileEdit', 'after-file-edit.js', 'after-file-edit.sh'],
  ['beforeShellExecution', 'pre-tool-use.js', 'before-shell-execution.sh'],
  ['beforeReadFile', 'pre-tool-use.js', 'before-read-file.sh'],
];
const legacy = (js = 'pre-tool-use.js') =>
  'XRAY_AI_PATH="/tmp" node node_modules/0xray/dist/integrations/cursor/hooks/' + js;
const current = (sh: string) => 'node_modules/0xray/dist/integrations/cursor/hooks/' + sh;
const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n';

let project: string;
let pkg: string;
let hooksPath: string;
let snap: string;

function touch(file: string, body = '{}\n') {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, body);
}

function setup(git = true) {
  project = mkdtempSync(path.join(tmpdir(), 'xray-legacy-1510-'));
  pkg = path.join(project, 'node_modules', '0xray');
  hooksPath = path.join(project, '.cursor', 'hooks.json');
  snap = path.join(project, '.xray', 'state', 'cursor-hook-wear');
  if (git) execFileSync('git', ['init', '-q'], { cwd: project, stdio: 'ignore' });
  touch(path.join(project, 'package.json'), '{"name":"consumer"}\n');
  touch(path.join(pkg, 'package.json'), '{"name":"0xray","version":"0.0.0"}\n');
  const src = path.join(repoRoot, 'src/integrations/cursor/hooks');
  const dest = path.join(pkg, 'dist/integrations/cursor/hooks');
  mkdirSync(dest, { recursive: true });
  for (const name of readdirSync(src)) {
    if (!name.endsWith('.sh') && name !== 'hooks.json') continue;
    copyFileSync(path.join(src, name), path.join(dest, name));
    if (name.endsWith('.sh')) chmodSync(path.join(dest, name), 0o755);
  }
}

beforeEach(() => setup(true));
afterEach(() => {
  rmSync(project, { recursive: true, force: true });
});

function put(doc: Doc | string) {
  touch(hooksPath, typeof doc === 'string' ? doc : json(doc));
}
function readDoc(): Doc {
  return JSON.parse(readFileSync(hooksPath, 'utf8')) as Doc;
}
function wear(git = true) {
  const code =
    'const [bridge, target, pkg] = process.argv.slice(1);const b=require(bridge);try{b.wearCursorHooks(target,pkg,()=>{},{suit:false});}' +
    'catch(e){console.error(String(e.message||e));process.exit(1);}';
  const home = path.join(project, '.test-home');
  mkdirSync(home, { recursive: true });
  const env = { ...process.env, HOME: home, FOUNDRY_MACHINE_HOME: home };
  delete env.CURSOR_PROJECT_DIR;
  if (!git) {
    return bridges.wearCursorHooks(project, pkg, () => {}, { suit: false });
  }
  return spawnSync(process.execPath, ['-e', code, bridgePath, project, pkg], {
    cwd: project, encoding: 'utf8', env, timeout: 30000,
  });
}
function runWear() {
  return wear(true) as ReturnType<typeof spawnSync>;
}
function expectWearOk() {
  const ran = runWear();
  expect(ran.status, String(ran.stderr) + String(ran.stdout) + String(ran.error || '')).toBe(0);
}

function expectCurrent(doc: Doc) {
  for (const [event, , sh] of EVENTS) {
    const expected: Entry = ['preToolUse', 'beforeShellExecution', 'beforeReadFile'].includes(event)
      ? { command: current(sh), failClosed: true }
      : { command: current(sh) };
    expect(doc.hooks[event].filter((entry) => entry.command === current(sh))).toEqual([expected]);
  }
  expect(JSON.stringify(doc)).not.toContain('XRAY_AI_PATH=');
}
function plantValidationFiles() {
  for (const rel of VALIDATE_PACK_PATHS) {
    if (!existsSync(path.join(pkg, rel))) touch(path.join(pkg, rel));
  }
  for (const rel of CONSUMER_WEAR_PATHS) {
    if (!existsSync(path.join(project, rel))) touch(path.join(project, rel));
  }
  touch(path.join(project, '.opencode/skills/mill/SKILL.md'));
  touch(path.join(project, '.opencode/skills/inspect/SKILL.md'));
  touch(path.join(pkg, 'vendor/@0xray/repertoire/package.json'));
}

describe('legacy XRAY_AI_PATH Cursor hook migration (#1510)', () => {
  it('upgrades a previously worn file containing only legacy 0xray hooks and keeps an exact backup', () => {
    expectWearOk();
    const original: Doc = { version: 1, hooks: {} };
    for (const [event, js] of EVENTS) original.hooks[event] = [{ command: legacy(js) }];
    put(original);
    const before = readFileSync(hooksPath, 'utf8');

    const ran = runWear();
    expect(String(ran.stderr)).toBe('');
    expect(ran.status).toBe(0);
    expectCurrent(readDoc());
    expect(readFileSync(path.join(snap, 'hooks.json.legacy-before'), 'utf8')).toBe(before);

    const once = readFileSync(hooksPath, 'utf8');
    expectWearOk();
    expect(readFileSync(hooksPath, 'utf8')).toBe(once);
  });

  it('upgrades a single legacy entry left beside current hooks after the last wear', () => {
    expectWearOk();
    const doc = readDoc();
    doc.hooks.preToolUse = [{ command: legacy() }];
    doc.hooks.preCompact.push({ command: legacy('pre-compact.js') });
    put(doc);
    const ran = runWear();
    expect(ran.status, String(ran.stderr)).toBe(0);
    expectCurrent(readDoc());
  });

  it('migrates legacy hooks on first wear', () => {
    put({ version: 1, hooks: { preToolUse: [{ command: legacy() }] } });
    const before = readFileSync(hooksPath, 'utf8');
    const ran = runWear();
    expect(ran.status, String(ran.stderr)).toBe(0);
    expectCurrent(readDoc());
    expect(readFileSync(path.join(snap, 'hooks.json.xray-before'), 'utf8')).toBe(before);
  });

  it('preserves previously worn custom non-0xray hooks in a mixed file', () => {
    const custom = { command: './my-hook.sh', timeout: 7 };
    const stop = { command: './stop.sh', timeout: 9 };
    put({ version: 1, hooks: { preToolUse: [custom], stop: [stop] } });
    expectWearOk();
    const doc = readDoc();
    doc.hooks.preToolUse = [custom, { command: legacy() }];
    put(doc);
    const ran = runWear();
    expect(ran.status, String(ran.stderr)).toBe(0);
    const after = readDoc();
    expect(after.hooks.preToolUse).toEqual([
      custom,
      { command: current('pre-tool-use.sh'), failClosed: true },
    ]);
    expect(after.hooks.stop).toEqual([stop]);
    expectCurrent(after);
  });

  it('preserves custom hooks and JSONC comments on a first mixed migration', () => {
    const custom = { command: './my-hook.sh', timeout: 7 };
    put('// user comment\n' + json({
      version: 1,
      hooks: { preToolUse: [custom, { command: legacy() }], stop: [{ command: './stop.sh' }] },
    }));
    const ran = runWear();
    expect(ran.status, String(ran.stderr)).toBe(0);
    const text = readFileSync(hooksPath, 'utf8');
    expect(text).toContain('// user comment');
    const doc = JSON.parse(text.replace('// user comment\n', '')) as Doc;
    expect(doc.hooks.preToolUse[0]).toEqual(custom);
    expect(doc.hooks.stop).toEqual([{ command: './stop.sh' }]);
    expectCurrent(doc);
  });

  it.each([
    ['custom user hook added after wear', { command: './my-new-hook.sh' }, 'stop'],
    ['legacy hook with an appended command', { command: legacy() + ' && ./my-hook.sh' }, 'preToolUse'],
    ['legacy hook with extra arguments', { command: legacy() + ' --custom' }, 'preToolUse'],
    ['legacy hook with a custom matcher', { command: legacy(), matcher: 'Shell' }, 'preToolUse'],
    ['legacy hook with failClosed disabled', { command: legacy(), failClosed: false }, 'preToolUse'],
    ['legacy hook on another event', { command: legacy() }, 'stop'],
  ] as Array<[string, Entry, string]>)('refuses to overwrite: %s', (_name, entry, event) => {
    expectWearOk();
    const doc = readDoc();
    doc.hooks.preToolUse = [{ command: legacy() }];
    doc.hooks[event] = event === 'preToolUse' ? [entry] : [...(doc.hooks[event] || []), entry];
    put(doc);
    const before = readFileSync(hooksPath, 'utf8');
    const written = readFileSync(path.join(snap, 'hooks.json.written'), 'utf8');

    const ran = runWear();
    expect(ran.status).not.toBe(0);
    expect(readFileSync(hooksPath, 'utf8')).toBe(before);
    expect(readFileSync(path.join(snap, 'hooks.json.written'), 'utf8')).toBe(written);
  });

  it('does not replace a user-modified legacy command on first wear', () => {
    const modified = { command: legacy() + ' && ./my-hook.sh' };
    put({ version: 1, hooks: { preToolUse: [modified] } });
    const before = readFileSync(hooksPath, 'utf8');
    const ran = runWear();
    expect(ran.status).not.toBe(0);
    expect(readFileSync(hooksPath, 'utf8')).toBe(before);
  });

  it('refuses to migrate a symlinked hooks file over a changed snapshot', () => {
    expectWearOk();
    const outside = path.join(project, 'user-hooks.json');
    const body = json({ version: 1, hooks: { preToolUse: [{ command: legacy() }] } });
    writeFileSync(outside, body);
    rmSync(hooksPath);
    symlinkSync(outside, hooksPath);
    expect(runWear().status).not.toBe(0);
    expect(readFileSync(outside, 'utf8')).toBe(body);
  });

  it('migrates legacy hooks outside git while preserving custom hooks', () => {
    rmSync(project, { recursive: true, force: true });
    setup(false);
    const custom = { command: 'node ./my-custom-hook.js', timeout: 4 };
    put({ version: 1, hooks: { preToolUse: [custom, { command: legacy() }], stop: [{ command: './stop.sh' }] } });
    wear(false);
    const doc = readDoc();
    expect(doc.hooks.preToolUse).toContainEqual(custom);
    expect(doc.hooks.preToolUse).toContainEqual({ command: '.cursor/hooks/pre-tool-use.sh', failClosed: true });
    expect(doc.hooks.stop).toEqual([{ command: './stop.sh' }]);
    expect(JSON.stringify(doc)).not.toContain('XRAY_AI_PATH=');
  });

  it('upgrades a previously worn non-git project and refuses later custom edits', () => {
    rmSync(project, { recursive: true, force: true });
    setup(false);
    const custom = { command: '.cursor/hooks/my-custom-hook.sh' };
    put({ version: 1, hooks: { preToolUse: [custom] } });
    wear(false);
    const doc = readDoc();
    const wornCustom = doc.hooks.preToolUse[0];
    doc.hooks.preToolUse = [wornCustom, { command: legacy() }];
    doc.hooks.preCompact = [{ command: legacy('pre-compact.js') }];
    put(doc);
    const before = readFileSync(hooksPath, 'utf8');
    wear(false);
    const after = readDoc();
    expect(after.hooks.preToolUse).toEqual([
      wornCustom,
      { command: '.cursor/hooks/pre-tool-use.sh', failClosed: true },
    ]);
    expect(after.hooks.preCompact).toEqual([{ command: '.cursor/hooks/pre-compact.sh' }]);
    expect(readFileSync(path.join(snap, 'hooks.json.legacy-before'), 'utf8')).toBe(before);

    after.hooks.preToolUse = [wornCustom, { command: legacy() }];
    after.hooks.stop = [{ command: './new-user-hook.sh' }];
    put(after);
    const edited = readFileSync(hooksPath, 'utf8');
    expect(() => wear(false)).toThrow(/differs from the last wear/);
    expect(readFileSync(hooksPath, 'utf8')).toBe(edited);
  });

  it('validate fails on unmigrated legacy hooks and passes after wear', async () => {
    expectWearOk();
    plantValidationFiles();
    expect(collectValidateReport(project).ok).toBe(true);

    const doc = readDoc();
    doc.hooks.preToolUse = [{ command: legacy() }];
    put('/* user comment */\n' + json(doc));
    const report = collectValidateReport(project);
    expect(report.ok).toBe(false);
    const check = report.checks.find((c) => !c.ok);
    expect(check?.detail).toContain('.cursor/hooks.json');
    expect(check?.detail).toContain('XRAY_AI_PATH=');
    expect(check?.detail).toContain('preToolUse');

    const cli = path.join(repoRoot, 'dist/cli/index.js');
    const runValidate = () => spawnSync(process.execPath, [cli, 'validate'], {
      cwd: project, encoding: 'utf8', env: process.env, timeout: 30000,
    });
    const failed = runValidate();
    expect(failed.status, failed.stdout + failed.stderr).toBe(1);
    expect(failed.stdout + failed.stderr).toContain('XRAY_AI_PATH=');

    put(doc);
    expectWearOk();
    expect(collectValidateReport(project).ok).toBe(true);
    const passed = runValidate();
    expect(passed.status, passed.stdout + passed.stderr).toBe(0);
  });

  it('validate accepts custom user hooks that do not use legacy 0xray commands', () => {
    expectWearOk();
    plantValidationFiles();
    const doc = readDoc();
    doc.hooks.stop = [{ command: './my-stop.sh' }];
    put('// XRAY_AI_PATH= is only a comment\n' + json(doc));
    expect(collectValidateReport(project).ok).toBe(true);
  });
});
