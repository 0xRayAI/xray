import { describe, it, expect } from 'vitest';
import { ProcessSpawner } from '../../../mcps/connection/process-spawner.js';

/**
 * #1455: spawned MCP children must not inherit secret env vars through the
 * XRAY_ / DYNAMO_ / GOVERNANCE_ prefixes. These tests spawn a real node child
 * through ProcessSpawner and read back the env the child actually received.
 */

const SECRET_VARS: Record<string, string> = {
  XRAY_API_KEY: 'dummy-xray-api-key',
  GOVERNANCE_API_KEY: 'dummy-governance-api-key',
  XRAY_LLM_API_KEY: 'dummy-llm-api-key',
  XRAY_GOVERNANCE_LLM_API_KEY: 'dummy-governance-llm-api-key',
  XRAY_JWT_SECRET: 'dummy-jwt-secret',
  XRAY_ENCRYPTION_KEY: 'dummy-encryption-key',
  XRAY_RELOAD_TOKEN: 'dummy-reload-token',
};

const NON_SECRET_VARS: Record<string, string> = {
  XRAY_ROOT: '/tmp/xray-root',
  XRAY_CONFIG_DIR: '/tmp/xray-config',
  XRAY_DEV_PATH: '/tmp/xray-dev',
  XRAY_LOG_LEVEL: 'debug',
  XRAY_LOGGING_ENABLED: 'true',
  XRAY_LOCAL_MODE: '1',
  XRAY_FORCE_MCP_GOVERNANCE: 'true',
  XRAY_GOVERNANCE_IN_PROCESS: '1',
  XRAY_LLM_ENDPOINT: 'https://llm.example.test/v1',
  XRAY_LLM_MODEL: 'test-model',
  GOVERNANCE_ENDPOINT: 'https://governance.example.test',
};

const OTHER_PREFIXED_VARS: Record<string, string> = {
  DYNAMO_SOLAR_URL: 'https://example.test/solar',
  XRAY_FUTURE_TOKEN: 'dummy-future-token',
  GOVERNANCE_SESSION_SECRET: 'dummy-session-secret',
};

const CHILD_SCRIPT = 'process.stdout.write(JSON.stringify(process.env))';

async function childEnv(configEnv?: Record<string, string>): Promise<Record<string, string>> {
  const spawner = new ProcessSpawner();
  const result = spawner.spawn({
    serverName: 'env-probe',
    command: process.execPath,
    args: ['-e', CHILD_SCRIPT],
    timeout: 30000,
    ...(configEnv ? { env: configEnv } : {}),
  });
  let out = '';
  result.stdout.on('data', (chunk: Buffer) => {
    out += chunk.toString();
  });
  await new Promise<void>((resolve, reject) => {
    result.process.on('error', reject);
    result.process.on('close', () => resolve());
  });
  return JSON.parse(out) as Record<string, string>;
}

async function withParentEnv<T>(vars: Record<string, string>, fn: () => Promise<T>): Promise<T> {
  const saved = new Map(Object.keys(vars).map((key) => [key, process.env[key]]));
  Object.assign(process.env, vars);
  try {
    return await fn();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

describe('ProcessSpawner env isolation (#1455)', () => {
  it('strips secret XRAY_/GOVERNANCE_ vars from a real spawned child', async () => {
    const env = await withParentEnv({ ...SECRET_VARS, ...NON_SECRET_VARS, ...OTHER_PREFIXED_VARS }, () => childEnv());
    for (const key of Object.keys(SECRET_VARS)) {
      expect(env[key], key + ' must not reach the MCP child').toBeUndefined();
    }
    const leaked = Object.values(SECRET_VARS).filter((value) => JSON.stringify(env).includes(value));
    expect(leaked).toEqual([]);
  });

  it('still forwards allowlisted non-secret runtime vars to the child', async () => {
    const env = await withParentEnv({ ...SECRET_VARS, ...NON_SECRET_VARS }, () => childEnv());
    for (const [key, value] of Object.entries(NON_SECRET_VARS)) {
      expect(env[key], key + ' should reach the MCP child').toBe(value);
    }
    expect(env.PATH ?? env.Path).toBe(process.env.PATH ?? process.env.Path);
  });

  it('does not forward unknown prefixed vars (no blanket prefix match)', async () => {
    const env = await withParentEnv(OTHER_PREFIXED_VARS, () => childEnv());
    for (const key of Object.keys(OTHER_PREFIXED_VARS)) {
      expect(env[key], key + ' is not allowlisted').toBeUndefined();
    }
  });

  it('keeps explicit per-server config.env as the opt-in channel', async () => {
    const env = await withParentEnv(SECRET_VARS, () => childEnv({ GOVERNANCE_API_KEY: 'explicit-config-value' }));
    expect(env.GOVERNANCE_API_KEY).toBe('explicit-config-value');
    expect(env.XRAY_API_KEY).toBeUndefined();
  });

  it('strips NODE_PATH from parent env and loader-injection vars from config.env in a real child (#1457)', async () => {
    const env = await withParentEnv({ NODE_PATH: '/tmp/hijack-node-path' }, () =>
      childEnv({
        NODE_OPTIONS: '--max-old-space-size=64',
        LD_PRELOAD: '/tmp/evil.so',
        BASH_ENV: '/tmp/evil.sh',
        NODE_EXTRA_CA_CERTS: '/tmp/evil.pem',
        SAFE_CHILD_FLAG: 'ok',
      }),
    );
    expect(env.NODE_PATH).toBeUndefined();
    expect(env.NODE_OPTIONS).toBeUndefined();
    expect(env.LD_PRELOAD).toBeUndefined();
    expect(env.BASH_ENV).toBeUndefined();
    expect(env.NODE_EXTRA_CA_CERTS).toBeUndefined();
    expect(env.SAFE_CHILD_FLAG).toBe('ok');
  });
});
