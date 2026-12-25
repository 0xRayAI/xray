import { spawn, ChildProcess } from 'child_process';
import { IServerConfig } from '../types/index.js';

/**
 * Spawn Result
 * Contains the spawned process and its stdio streams
 */
export interface SpawnResult {
  process: ChildProcess;
  stdout: NodeJS.ReadableStream;
  stdin: NodeJS.WritableStream;
  stderr: NodeJS.ReadableStream;
}

/** Host runtime variables every spawned MCP child needs (matched case-insensitively, e.g. Windows `Path`). */
const RUNTIME_ENV_KEYS = [
  'PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP',
  'LANG', 'LC_ALL',
];

/**
 * Non-secret 0xRay runtime variables forwarded to spawned MCP children (#1455, RQ-D3-04).
 * Paths, modes, flags, log settings, model names, and endpoints only.
 * Secret keys, tokens, and passwords (for example XRAY_API_KEY, GOVERNANCE_API_KEY,
 * XRAY_LLM_API_KEY, XRAY_GOVERNANCE_LLM_API_KEY, XRAY_JWT_SECRET, XRAY_ENCRYPTION_KEY,
 * XRAY_RELOAD_TOKEN) are never forwarded from the parent env. A server that needs one
 * must receive it through its explicit per-server `config.env`.
 */
export const NON_SECRET_RUNTIME_ENV_KEYS = [
  // Paths
  'XRAY_ROOT', 'XRAY_CONFIG_DIR', 'XRAY_DEV_PATH',
  // Logging
  'XRAY_LOG_LEVEL', 'XRAY_LOGGING_ENABLED', 'XRAY_ACTIVITY_LOGGING', 'XRAY_ACTIVITY_CONSOLE',
  'XRAY_PERFORMANCE_MODE',
  // Modes and flags
  'XRAY_LOCAL_MODE', 'XRAY_TEST_MODE', 'XRAY_CLI_MODE', 'XRAY_FORCE_MCP_GOVERNANCE',
  'XRAY_GOVERNANCE_IN_PROCESS', 'XRAY_GOVERNANCE_ALLOW_HERMES', 'XRAY_CONFER_FIXTURE',
  // Direct LLM governance settings (not the API keys)
  'XRAY_LLM_ENABLED', 'XRAY_LLM_ENDPOINT', 'XRAY_LLM_MODEL',
  'XRAY_GOVERNANCE_LLM_ENABLED', 'XRAY_GOVERNANCE_LLM_ENDPOINT', 'XRAY_GOVERNANCE_LLM_MODEL',
  // External governance endpoint (URL, not a credential)
  'GOVERNANCE_ENDPOINT',
];

const ALLOWED_ENV_KEYS = new Set([...RUNTIME_ENV_KEYS, ...NON_SECRET_RUNTIME_ENV_KEYS]);

/**
 * Non-secret HTTP transport settings read by the host-launched governance and skills
 * servers (`MCP_PORT` selects Streamable HTTP over stdio). Forwarded only to those
 * two servers on the `0xray mcp <server>` CLI path (#1460).
 */
const HTTP_TRANSPORT_ENV_KEYS: Record<string, readonly string[]> = {
  governance: ['MCP_PORT', 'MCP_HOST', 'MCP_ALLOWED_HOSTS'],
  skills: ['MCP_PORT', 'MCP_HOST'],
};

/**
 * Per-server secret opt-in for the `0xray mcp <server>` CLI path (#1460).
 * `GOVERNANCE_API_KEY` authenticates the governance HTTP transport
 * (`governance.server.ts` runHttp), which hosts launch through `0xray mcp governance`.
 * No other CLI MCP server receives a parent secret.
 */
const SERVER_SECRET_ENV_OPT_IN: Record<string, readonly string[]> = {
  governance: ['GOVERNANCE_API_KEY'],
};

/**
 * Loader/runtime injection variables that must never be injected via per-server `config.env`.
 */
const DENIED_CONFIG_ENV_KEYS = new Set([
  'NODE_OPTIONS',
  'LD_PRELOAD',
  'LD_LIBRARY_PATH',
  'DYLD_INSERT_LIBRARIES',
  'DYLD_LIBRARY_PATH',
  'BASH_ENV',
  'ENV',
  'NODE_EXTRA_CA_CERTS',
]);

export interface McpServerEnvOptions {
  /** CLI MCP server name (`governance`, `skills`, ...). Enables that server's per-server opt-ins. */
  server?: string;
  /** Explicit env overlay (ProcessSpawner per-server `config.env`). Loader-injection keys are dropped. */
  explicitEnv?: Record<string, string | undefined>;
}

/**
 * Build the env for a spawned MCP child (#1455, #1460).
 * Copies only the shared non-secret allowlist from `parentEnv` (case-insensitive key match,
 * so Windows `Path` is kept), then the per-server opt-ins for `options.server`, then the
 * explicit overlay minus loader-injection variables. Every other parent variable, including
 * ambient secrets such as `XRAY_API_KEY`, `GITHUB_TOKEN`, and `DYNAMO_RECEIPT_KEY`, is dropped.
 * Used by both `ProcessSpawner.spawn` and the `0xray mcp <server>` CLI launcher.
 */
export function buildMcpServerEnv(
  parentEnv: NodeJS.ProcessEnv,
  options: McpServerEnvOptions = {},
): Record<string, string> {
  const perServer = new Set<string>();
  if (options.server) {
    if (Object.hasOwn(HTTP_TRANSPORT_ENV_KEYS, options.server)) {
      for (const key of HTTP_TRANSPORT_ENV_KEYS[options.server] ?? []) perServer.add(key);
    }
    if (Object.hasOwn(SERVER_SECRET_ENV_OPT_IN, options.server)) {
      for (const key of SERVER_SECRET_ENV_OPT_IN[options.server] ?? []) perServer.add(key);
    }
  }
  const safeEnv: Record<string, string> = {};
  for (const [key, value] of Object.entries(parentEnv)) {
    if (!value) continue;
    const upper = key.toUpperCase();
    if (ALLOWED_ENV_KEYS.has(upper) || perServer.has(upper)) {
      safeEnv[key] = value;
    }
  }
  for (const [key, value] of Object.entries(options.explicitEnv ?? {})) {
    if (value === undefined) continue;
    if (DENIED_CONFIG_ENV_KEYS.has(key.toUpperCase())) continue;
    safeEnv[key] = value;
  }
  return safeEnv;
}

/**
 * Process Spawner
 * Handles spawning of MCP server processes
 */
export class ProcessSpawner {
  /**
   * Spawn a new process with the given configuration
   * @param config - Server configuration containing command, args, env, and basePath
   * @returns SpawnResult with process and stdio streams
   */
  spawn(config: IServerConfig): SpawnResult {
    if (typeof config.command !== 'string' || config.command.trim().length === 0) {
      throw new Error('ProcessSpawner: config.command must be a non-empty string');
    }
    if (config.command.includes('\0')) {
      throw new Error('ProcessSpawner: config.command must not contain NUL bytes');
    }
    const args = config.args ?? [];
    for (const arg of args) {
      if (typeof arg !== 'string' || arg.includes('\0')) {
        throw new Error('ProcessSpawner: config.args must not contain NUL bytes');
      }
    }

    const safeEnv = buildMcpServerEnv(process.env, config.env ? { explicitEnv: config.env } : {});

    const proc = spawn(config.command, args, {
      env: safeEnv,
      cwd: config.basePath,
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
    });

    return {
      process: proc,
      stdout: proc.stdout,
      stdin: proc.stdin,
      stderr: proc.stderr,
    };
  }
}
