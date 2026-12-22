import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Regression for #1426 (Phase 1 PR 1D): CLI stub cleanup.
const root = process.cwd();
const cli = path.join(root, 'dist/cli/index.js');

function run(args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 20000 });
}

describe.skipIf(!existsSync(cli))('#1426 CLI stub cleanup', () => {
  it('drops publish-agent and credible from --help', () => {
    const result = run(['--help']);
    expect(result.status, result.stderr).toBe(0);
    const help = result.stdout + result.stderr;
    expect(help).not.toMatch(/\bpublish-agent\b/);
    expect(help).not.toMatch(/\bcredible\b/);
  });

  it('rejects publish-agent and credible as unknown commands', () => {
    for (const args of [['publish-agent'], ['credible', 'init']]) {
      const result = run(args);
      expect(result.status, args.join(' ')).not.toBe(0);
    }
  });

  it('keeps antigravity status working', () => {
    const help = run(['--help']);
    expect(help.stdout + help.stderr).toMatch(/\bantigravity\b/);
    const sub = run(['antigravity', '--help']);
    expect(sub.status, sub.stderr).toBe(0);
    expect(sub.stdout + sub.stderr).toMatch(/\bstatus\b/);
    const status = run(['antigravity', 'status']);
    expect(status.status, status.stderr).toBe(0);
    for (const kept of ['storyteller', 'witness', 'grok', 'hermes', 'openclaw', 'opencode']) {
      expect(help.stdout + help.stderr, kept).toMatch(new RegExp('\\b' + kept + '\\b'));
    }
  });

  it('sets XRAY_FORCE_MCP_GOVERNANCE once in the mcp server launcher', () => {
    const source = readFileSync(path.join(root, 'src/cli/index.ts'), 'utf8');
    const assignments = source.match(/env\.XRAY_FORCE_MCP_GOVERNANCE\s*=\s*'true'/g) ?? [];
    expect(assignments).toHaveLength(1);
  });

  it('removes the stub command files', () => {
    expect(existsSync(path.join(root, 'src/cli/commands/publish-agent.ts'))).toBe(false);
    expect(existsSync(path.join(root, 'src/cli/commands/credible-init.ts'))).toBe(false);
  });
});
