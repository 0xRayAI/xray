import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = process.cwd();
const cli = path.join(root, 'dist/cli/index.js');
let dir: string;
let preload: string;

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'xray-cli-errors-1524-'));
  preload = path.join(dir, 'throw.cjs');
  const commander = createRequire(path.join(root, 'package.json')).resolve('commander');
  writeFileSync(
    preload,
    'const { Command, CommanderError } = require(' + JSON.stringify(commander) + ');\n' +
      [
        'Command.prototype.parse = function () {',
        '  const message = "unexpected CLI failure";',
        '  const kind = process.env.XRAY_TEST_CLI_ERROR;',
        '  if (kind === "string") throw message;',
        '  if (kind === "commander") throw new CommanderError(1, "commander.unknownCommand", message);',
        '  const error = new Error(message);',
        '  if (kind === "coded") error.code = "commander.unknownCommand";',
        '  throw error;',
        '};',
      ].join('\n'),
  );
});

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

function run(args: string[], errorKind?: string) {
  return spawnSync(process.execPath, [...(errorKind ? ['--require', preload] : []), cli, ...args], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 15000,
    env: {
      ...process.env,
      HOME: dir,
      USERPROFILE: dir,
      ...(errorKind ? { XRAY_TEST_CLI_ERROR: errorKind } : {}),
    },
  });
}

describe('#1524 CLI errors are printed once', () => {
  const cases: [string[], string][] = [
    [['nonexistent-cmd'], "error: unknown command 'nonexistent-cmd'"],
    [['--nonexistent-flag'], "error: unknown option '--nonexistent-flag'"],
    [['statu'], "error: unknown command 'statu'\n(Did you mean status?)"],
    [['status', '--nonexistent-flag'], "error: unknown option '--nonexistent-flag'"],
    [['mcp-install'], "error: missing required argument 'name'"],
    [['monitor', '--lines'], "error: option '-n, --lines <count>' argument missing"],
    [['plugin', 'nonexistent-cmd'], "error: unknown command 'nonexistent-cmd'"],
  ];

  it.each(cases)('0xray %j prints its error once to stderr', (args, message) => {
    const result = run(args);
    expect(result.error).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).not.toBe(0);
    expect(result.status).not.toBeNull();
    expect(result.stderr.split(message).length - 1).toBe(1);
    expect(result.stderr).toBe(message + '\n');
    expect(result.stdout).toBe('');
  });

  it.each([['--help'], ['status', '--help'], ['--version']])(
    'preserves successful 0xray %s',
    (flag, ...rest) => {
      const result = run([flag, ...rest]);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout.length).toBeGreaterThan(0);
      expect(result.stderr).toBe('');
    },
  );

  it.each(['runtime', 'coded', 'commander', 'string'])(
    'still reports an unexpected %s error',
    (kind) => {
      const result = run(['status'], kind);
      expect(result.status, result.stdout + result.stderr).toBe(1);
      expect(result.stderr).toBe('unexpected CLI failure\n');
    },
  );
});
