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
  'PATH', 'HOME', 'NODE_PATH', 'TMPDIR', 'TEMP', 'TMP',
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
    const safeEnv: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (!value) continue;
      if (ALLOWED_ENV_KEYS.has(key.toUpperCase())) {
        safeEnv[key] = value;
      }
    }
    const proc = spawn(config.command, config.args, {
      env: { ...safeEnv, ...config.env },
      cwd: config.basePath,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    return {
      process: proc,
      stdout: proc.stdout,
      stdin: proc.stdin,
      stderr: proc.stderr,
    };
  }
}
