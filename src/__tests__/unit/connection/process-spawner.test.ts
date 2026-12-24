import { describe, it, expect, vi, beforeEach } from 'vitest';
import { spawn, ChildProcess } from 'child_process';
import { ProcessSpawner } from '../../../mcps/connection/process-spawner.js';
import type { IServerConfig } from '../../../mcps/types/index.js';

// Mock child_process
vi.mock('child_process', () => ({
  spawn: vi.fn(),
}));

describe('ProcessSpawner', () => {
  let spawner: ProcessSpawner;
  let mockSpawn: ReturnType<typeof vi.fn>;

  const mockConfig: IServerConfig = {
    serverName: 'test-server',
    command: 'node',
    args: ['server.js'],
    timeout: 30000,
    env: { TEST_VAR: 'value' },
    basePath: '/test/path',
  };

  beforeEach(() => {
    spawner = new ProcessSpawner();
    mockSpawn = vi.mocked(spawn);
    mockSpawn.mockClear();
  });

  describe('spawn', () => {
    it('should spawn a process with correct configuration', () => {
      const mockProcess = {
        stdout: { on: vi.fn() },
        stdin: { write: vi.fn() },
        stderr: { on: vi.fn() },
        kill: vi.fn(),
      } as unknown as ChildProcess;

      mockSpawn.mockReturnValue(mockProcess);

      const result = spawner.spawn(mockConfig);

      expect(mockSpawn).toHaveBeenCalledWith(
        'node',
        ['server.js'],
        {
          env: expect.objectContaining({
            TEST_VAR: 'value',
          }),
          cwd: '/test/path',
          stdio: ['pipe', 'pipe', 'pipe'],
          shell: false,
        }
      );

      expect(result.process).toBe(mockProcess);
      expect(result.stdout).toBe(mockProcess.stdout);
      expect(result.stdin).toBe(mockProcess.stdin);
      expect(result.stderr).toBe(mockProcess.stderr);
    });

    it('should spawn without optional env and basePath', () => {
      const configWithoutOptional: IServerConfig = {
        serverName: 'test-server',
        command: 'python',
        args: ['script.py'],
        timeout: 30000,
      };

      const mockProcess = {
        stdout: { on: vi.fn() },
        stdin: { write: vi.fn() },
        stderr: { on: vi.fn() },
        kill: vi.fn(),
      } as unknown as ChildProcess;

      mockSpawn.mockReturnValue(mockProcess);

      const result = spawner.spawn(configWithoutOptional);

      expect(mockSpawn).toHaveBeenCalledWith(
        'python',
        ['script.py'],
        {
          env: expect.any(Object),
          cwd: undefined,
          stdio: ['pipe', 'pipe', 'pipe'],
          shell: false,
        }
      );

      expect(result.process).toBe(mockProcess);
    });

    it('should merge environment variables correctly', () => {
      const mockProcess = {
        stdout: { on: vi.fn() },
        stdin: { write: vi.fn() },
        stderr: { on: vi.fn() },
        kill: vi.fn(),
      } as unknown as ChildProcess;

      mockSpawn.mockReturnValue(mockProcess);

      const configWithEnv: IServerConfig = {
        serverName: 'test-server',
        command: 'node',
        args: ['app.js'],
        timeout: 30000,
        env: {
          CUSTOM_VAR: 'custom_value',
          PATH: '/custom/path',
        },
      };

      spawner.spawn(configWithEnv);

      const callArgs = mockSpawn.mock.calls[0][2];
      expect(callArgs.env).toMatchObject({
        CUSTOM_VAR: 'custom_value',
        PATH: '/custom/path',
      });
    });

    it('should handle empty args array', () => {
      const mockProcess = {
        stdout: { on: vi.fn() },
        stdin: { write: vi.fn() },
        stderr: { on: vi.fn() },
        kill: vi.fn(),
      } as unknown as ChildProcess;

      mockSpawn.mockReturnValue(mockProcess);

      const configNoArgs: IServerConfig = {
        serverName: 'test-server',
        command: 'echo',
        args: [],
        timeout: 30000,
      };

      spawner.spawn(configNoArgs);

      expect(mockSpawn).toHaveBeenCalledWith(
        'echo',
        [],
        expect.any(Object)
      );
    });

    it('should handle complex command with multiple args', () => {
      const mockProcess = {
        stdout: { on: vi.fn() },
        stdin: { write: vi.fn() },
        stderr: { on: vi.fn() },
        kill: vi.fn(),
      } as unknown as ChildProcess;

      mockSpawn.mockReturnValue(mockProcess);

      const configComplex: IServerConfig = {
        serverName: 'test-server',
        command: 'npx',
        args: ['tsx', '--watch', 'server.ts', '--port', '8080'],
        timeout: 30000,
        env: { NODE_ENV: 'development' },
        basePath: '/project',
      };

      spawner.spawn(configComplex);

      expect(mockSpawn).toHaveBeenCalledWith(
        'npx',
        ['tsx', '--watch', 'server.ts', '--port', '8080'],
        expect.objectContaining({
          cwd: '/project',
        })
      );
    });

    it('forwards allowlisted non-secret runtime vars and drops secrets and unrelated keys', () => {
      const keys = ['XRAY_ROOT', 'GOVERNANCE_ENDPOINT', 'GOVERNANCE_API_KEY', 'DYNAMO_SOLAR_URL', 'UNRELATED_SECRET'];
      const saved = new Map(keys.map((key) => [key, process.env[key]]));
      process.env.XRAY_ROOT = '/tmp/xray-root';
      process.env.GOVERNANCE_ENDPOINT = 'https://governance.example.test';
      process.env.GOVERNANCE_API_KEY = 'gov-test';
      process.env.DYNAMO_SOLAR_URL = 'https://example.test/solar';
      process.env.UNRELATED_SECRET = 'nope';
      try {
        const mockProcess = {
          stdout: { on: vi.fn() },
          stdin: { write: vi.fn() },
          stderr: { on: vi.fn() },
          kill: vi.fn(),
        } as unknown as ChildProcess;
        mockSpawn.mockReturnValue(mockProcess);
        spawner.spawn({
          serverName: 'test-server',
          command: 'node',
          args: ['server.js'],
          timeout: 30000,
        });
        const env = mockSpawn.mock.calls[0][2].env as Record<string, string>;
        expect(env.XRAY_ROOT).toBe('/tmp/xray-root');
        expect(env.GOVERNANCE_ENDPOINT).toBe('https://governance.example.test');
        expect(env.GOVERNANCE_API_KEY).toBeUndefined();
        expect(env.DYNAMO_SOLAR_URL).toBeUndefined();
        expect(env.UNRELATED_SECRET).toBeUndefined();
      } finally {
        for (const [key, value] of saved) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }
    });

    it('forwards Path and a mixed-case allowlisted runtime var', () => {
      const savedPath = process.env.Path;
      const savedRoot = process.env.Xray_Root;
      process.env.Path = 'C:\\Windows\\system32';
      process.env.Xray_Root = '/tmp/xray-root';
      try {
        const mockProcess = {
          stdout: { on: vi.fn() },
          stdin: { write: vi.fn() },
          stderr: { on: vi.fn() },
          kill: vi.fn(),
        } as unknown as ChildProcess;
        mockSpawn.mockReturnValue(mockProcess);
        spawner.spawn({
          serverName: 'test-server',
          command: 'node',
          args: ['server.js'],
          timeout: 30000,
        });
        const env = mockSpawn.mock.calls[0][2].env as Record<string, string>;
        expect(env.Path).toBe('C:\\Windows\\system32');
        expect(env.Xray_Root).toBe('/tmp/xray-root');
      } finally {
        if (savedPath === undefined) delete process.env.Path;
        else process.env.Path = savedPath;
        if (savedRoot === undefined) delete process.env.Xray_Root;
        else process.env.Xray_Root = savedRoot;
      }
    });

    it('passes shell: false explicitly and drops NODE_PATH from inherited env (#1457)', () => {
      const savedNodePath = process.env.NODE_PATH;
      process.env.NODE_PATH = '/tmp/hijack-modules';
      try {
        const mockProcess = {
          stdout: { on: vi.fn() },
          stdin: { write: vi.fn() },
          stderr: { on: vi.fn() },
          kill: vi.fn(),
        } as unknown as ChildProcess;
        mockSpawn.mockReturnValue(mockProcess);
        spawner.spawn({
          serverName: 'test-server',
          command: 'node',
          args: ['server.js'],
          timeout: 30000,
        });
        const opts = mockSpawn.mock.calls[0][2];
        expect(opts.shell).toBe(false);
        expect((opts.env as Record<string, string>).NODE_PATH).toBeUndefined();
      } finally {
        if (savedNodePath === undefined) delete process.env.NODE_PATH;
        else process.env.NODE_PATH = savedNodePath;
      }
    });

    it('strips dangerous loader/exec vars from config.env case-insensitively (#1457)', () => {
      const mockProcess = {
        stdout: { on: vi.fn() },
        stdin: { write: vi.fn() },
        stderr: { on: vi.fn() },
        kill: vi.fn(),
      } as unknown as ChildProcess;
      mockSpawn.mockReturnValue(mockProcess);
      spawner.spawn({
        serverName: 'test-server',
        command: 'node',
        args: ['server.js'],
        timeout: 30000,
        env: {
          NODE_OPTIONS: '--require /tmp/evil.js',
          node_options: '--inspect',
          LD_PRELOAD: '/tmp/evil.so',
          ld_library_path: '/tmp/evil-lib',
          DYLD_INSERT_LIBRARIES: '/tmp/evil.dylib',
          DYLD_LIBRARY_PATH: '/tmp/evil-dylib',
          BASH_ENV: '/tmp/evil.sh',
          ENV: '/tmp/evil.sh',
          NODE_EXTRA_CA_CERTS: '/tmp/evil.pem',
          SAFE_CUSTOM_VAR: 'kept',
        },
      });
      const env = mockSpawn.mock.calls[0][2].env as Record<string, string>;
      for (const bad of [
        'NODE_OPTIONS', 'node_options', 'LD_PRELOAD', 'ld_library_path',
        'DYLD_INSERT_LIBRARIES', 'DYLD_LIBRARY_PATH', 'BASH_ENV', 'ENV', 'NODE_EXTRA_CA_CERTS',
      ]) {
        expect(env[bad], bad + ' must be stripped').toBeUndefined();
      }
      expect(env.SAFE_CUSTOM_VAR).toBe('kept');
    });

    it('rejects empty command and NUL bytes in command or args before calling spawn (#1457)', () => {
      expect(() => spawner.spawn({
        serverName: 'test-server',
        command: '   ',
        args: ['server.js'],
        timeout: 30000,
      })).toThrow(/command/i);
      expect(() => spawner.spawn({
        serverName: 'test-server',
        command: 'node\0--evil',
        args: ['server.js'],
        timeout: 30000,
      })).toThrow(/NUL|invalid/i);
      expect(() => spawner.spawn({
        serverName: 'test-server',
        command: 'node',
        args: ['server.js\0extra'],
        timeout: 30000,
      })).toThrow(/NUL|invalid/i);
      expect(mockSpawn).not.toHaveBeenCalled();
    });
  });
});
