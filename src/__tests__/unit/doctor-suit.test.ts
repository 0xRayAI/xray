import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runDoctor } from '../../cli/commands/doctor.js';

function skill(dir: string, name: string): void {
  const file = path.join(dir, '.opencode', 'skills', name, 'SKILL.md');
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, '# skill\n');
}

describe('doctor wear proof and goggles', () => {
  it('does not treat cursor-hook-wear meta.json as the only worn proof', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), '0xray-doctor-meta-'));
    mkdirSync(path.join(dir, '.xray', 'state', 'cursor-hook-wear'), { recursive: true });
    writeFileSync(path.join(dir, '.xray', 'state', 'cursor-hook-wear', 'meta.json'), '{}\n');
    const metaOnly = runDoctor(dir);
    expect(metaOnly.text).toContain('not worn');
    expect(metaOnly.text).not.toContain('worn (Cursor hooks not installed; git hooks skipped (non-git directory))');
    // No package or repertoire installed: hard errors exit 1 (#1482).
    expect(metaOnly.exitCode).toBe(1);

    skill(dir, 'mill');
    const millOnly = runDoctor(dir);
    expect(millOnly.text).toContain('not worn');
  });

  it('counts a non-git sound seat as worn without a mill skill', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), '0xray-doctor-sound-'));
    mkdirSync(path.join(dir, '.xray'), { recursive: true });
    writeFileSync(path.join(dir, '.xray', 'features.json'), '{}\n');
    writeFileSync(path.join(dir, 'foundry.json'), `${JSON.stringify({ plant: 'sound' })}\n`);
    for (const name of ['sound', 'sound-inspect', 'sound-mixer']) skill(dir, name);
    const result = runDoctor(dir);
    expect(result.text).toContain('worn (Cursor hooks not installed; git hooks skipped (non-git directory))');
    expect(result.text).not.toContain('not worn');
    // No package or repertoire installed: hard errors exit 1 (#1482).
    expect(result.exitCode).toBe(1);
  });

  it('fails when goggles.enabled is false', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), '0xray-doctor-goggles-'));
    mkdirSync(path.join(dir, '.xray'), { recursive: true });
    writeFileSync(
      path.join(dir, '.xray', 'features.json'),
      `${JSON.stringify({ goggles: { enabled: false } })}\n`,
    );
    skill(dir, 'mill');
    skill(dir, 'inspect');
    // Install the package and repertoire so the only error left is goggles.
    mkdirSync(path.join(dir, 'node_modules', '0xray', 'vendor', '@0xray', 'repertoire'), { recursive: true });
    writeFileSync(
      path.join(dir, 'node_modules', '0xray', 'vendor', '@0xray', 'repertoire', 'package.json'),
      '{"name":"@0xray/repertoire","version":"0.2.9"}\n',
    );
    const off = runDoctor(dir);
    expect(off.exitCode).toBe(1);
    expect(off.text).toContain('Project guidance (goggles) is turned off');

    writeFileSync(path.join(dir, '.xray', 'features.json'), `${JSON.stringify({ goggles: { enabled: true } })}\n`);
    const on = runDoctor(dir);
    expect(on.exitCode).toBe(0);
    expect(on.text).not.toContain('goggles off');
  });

  it('rejects Node below the patched 24.22.3 LTS', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), '0xray-doctor-node-'));
    const stale = runDoctor(dir, 'v24.22.1');
    expect(stale.text).toContain('Node.js version too old');
    expect(stale.text).toContain('Upgrade to Node.js 24.22.3+');
    const patched = runDoctor(dir, 'v24.22.3');
    expect(patched.text).toContain('✅ Node.js version: v24.22.3');
    expect(patched.text).not.toContain('Node.js version too old');
  });

  it('says worn inside a git work tree', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), '0xray-doctor-git-'));
    execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
    mkdirSync(path.join(dir, '.xray'), { recursive: true });
    writeFileSync(path.join(dir, '.xray', 'features.json'), '{}\n');
    skill(dir, 'mill');
    skill(dir, 'inspect');
    const result = runDoctor(dir);
    expect(result.text).toMatch(/^worn$/m);
    expect(result.text).not.toContain('not worn');
    // No package or repertoire installed: hard errors exit 1 (#1482).
    expect(result.exitCode).toBe(1);
  });

  it('names the packed vendor repertoire and misses when no copy is on disk', () => {
    const missing = mkdtempSync(path.join(os.tmpdir(), '0xray-doctor-rep-miss-'));
    const missed = runDoctor(missing);
    expect(missed.text).toContain('repertoire missing');
    expect(missed.text).not.toContain('No issues found');
    // A missing repertoire is a hard error and exits 1 (#1482).
    expect(missed.exitCode).toBe(1);

    const dir = mkdtempSync(path.join(os.tmpdir(), '0xray-doctor-rep-packed-'));
    const pkg = path.join(dir, 'node_modules', '0xray', 'vendor', '@0xray', 'repertoire', 'package.json');
    mkdirSync(path.dirname(pkg), { recursive: true });
    writeFileSync(pkg, `${JSON.stringify({ name: '@0xray/repertoire', version: '0.2.9' })}\n`);
    const found = runDoctor(dir);
    expect(found.text).toContain('✅ repertoire: @0xray/repertoire@0.2.9');
    expect(found.text).not.toContain('repertoire missing');
    expect(found.exitCode).toBe(0);
  });

  it('reports an exit-gate module crash instead of a notes defect', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), '0xray-doctor-gate-crash-'));
    const gateDir = path.join(dir, 'house', 'live', 'tools');
    mkdirSync(gateDir, { recursive: true });
    mkdirSync(path.join(dir, '.xray', 'state'), { recursive: true });
    writeFileSync(path.join(dir, '.xray', 'state', 'NOTES.md'), '## This turn\n');
    writeFileSync(
      path.join(gateDir, 'exit-gate.mjs'),
      "import './missing-packed-module.mjs';\n",
    );
    const result = runDoctor(dir);
    expect(result.text).toContain('exit gate crashed: a packed module is missing');
    expect(result.text).not.toContain('named defect');
  });
});
