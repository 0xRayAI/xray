import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runDoctor } from '../../cli/commands/doctor.js';

const PATCHED_NODE = 'v24.24.0';

function tempDir(tag: string): string {
  return mkdtempSync(path.join(os.tmpdir(), `0xray-doctor-exit-${tag}-`));
}

function installPackage(dir: string): void {
  mkdirSync(path.join(dir, 'node_modules', '0xray'), { recursive: true });
  writeFileSync(path.join(dir, 'node_modules', '0xray', 'package.json'), '{"name":"0xray","version":"4.0.0"}\n');
}

function installRepertoire(dir: string): void {
  const pkg = path.join(dir, 'node_modules', '@0xray', 'repertoire', 'package.json');
  mkdirSync(path.dirname(pkg), { recursive: true });
  writeFileSync(pkg, '{"name":"@0xray/repertoire","version":"0.2.9"}\n');
}

/** Healthy install: package + repertoire present, config dir present, goggles on. */
function healthyDir(tag: string): string {
  const dir = tempDir(tag);
  installPackage(dir);
  installRepertoire(dir);
  mkdirSync(path.join(dir, '.xray'), { recursive: true });
  writeFileSync(path.join(dir, '.xray', 'features.json'), '{}\n');
  return dir;
}

describe('doctor exit code (#1482)', () => {
  it('exits 1 when the xray package is not installed', () => {
    const dir = healthyDir('no-pkg');
    rmSync(path.join(dir, 'node_modules', '0xray'), { recursive: true, force: true });
    const result = runDoctor(dir, PATCHED_NODE);
    expect(result.text).toContain('xray package not installed');
    expect(result.exitCode).toBe(1);
  });

  it('exits 1 when Node is below the patched LTS', () => {
    const result = runDoctor(healthyDir('old-node'), 'v24.22.1');
    expect(result.text).toContain('Node.js version too old');
    expect(result.exitCode).toBe(1);
  });

  it('exits 1 when repertoire is missing', () => {
    const dir = tempDir('no-rep');
    installPackage(dir);
    mkdirSync(path.join(dir, '.xray'), { recursive: true });
    const result = runDoctor(dir, PATCHED_NODE);
    expect(result.text).toContain('repertoire missing');
    expect(result.exitCode).toBe(1);
  });

  it('exits 1 when the packed exit gate crashes', () => {
    const dir = healthyDir('gate-crash');
    const gateDir = path.join(dir, 'house', 'live', 'tools');
    mkdirSync(gateDir, { recursive: true });
    mkdirSync(path.join(dir, '.xray', 'state'), { recursive: true });
    writeFileSync(path.join(dir, '.xray', 'state', 'NOTES.md'), '## This turn\n');
    writeFileSync(path.join(gateDir, 'exit-gate.mjs'), "import './missing-packed-module.mjs';\n");
    const result = runDoctor(dir, PATCHED_NODE);
    expect(result.text).toContain('exit gate crashed');
    expect(result.exitCode).toBe(1);
  });

  it('exits 1 when goggles are off', () => {
    const dir = healthyDir('goggles-off');
    writeFileSync(path.join(dir, '.xray', 'features.json'), '{"goggles":{"enabled":false}}\n');
    const result = runDoctor(dir, PATCHED_NODE);
    expect(result.exitCode).toBe(1);
  });

  it('exits 0 when there are only warnings (.mcp.json conflict, no config dir)', () => {
    const dir = tempDir('warn-only');
    installPackage(dir);
    installRepertoire(dir);
    writeFileSync(path.join(dir, '.mcp.json'), '{}\n');
    const result = runDoctor(dir, PATCHED_NODE);
    expect(result.text).toContain('Found .mcp.json');
    expect(result.text).toContain('No opencode.json or config directory found');
    expect(result.text).toContain('No issues found');
    expect(result.exitCode).toBe(0);
  });

  it('exits 0 on a clean run', () => {
    const result = runDoctor(healthyDir('clean'), PATCHED_NODE);
    expect(result.text).toContain('No issues found');
    expect(result.text).not.toContain('Found .mcp.json');
    expect(result.exitCode).toBe(0);
  });
});
