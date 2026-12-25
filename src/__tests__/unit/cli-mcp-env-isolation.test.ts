import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * #1460: `0xray mcp <server>` (src/cli/index.ts) must not forward the whole parent
 * env to the spawned MCP server child. These tests compile the CLI into an isolated
 * temp package root, replace each MCP server entry with a probe that prints the env
 * it received, and run the real `mcp <server>` command end to end.
 */

const root = process.cwd();
const TMP_BASE = process.env.TMPDIR || root;

const SERVER_ENTRIES: Record<string, string> = {
  governance: 'dist/mcps/governance.server.js',
  skills: 'dist/mcps/knowledge-skills/skill-invocation.server.js',
  researcher: 'dist/mcps/researcher.server.js',
  'code-review': 'dist/mcps/knowledge-skills/code-review.server.js',
  'architect-tools': 'dist/mcps/architect-tools.server.js',
  enforcer: 'dist/mcps/enforcer-tools.server.js',
  orchestrator: 'dist/mcps/orchestrator.server.js',
};
const ALL_SERVERS = Object.keys(SERVER_ENTRIES);

const SECRET_VARS: Record<string, string> = {
  XRAY_API_KEY: 'dummy-xray-api-key-1460',
  GOVERNANCE_API_KEY: 'dummy-governance-api-key-1460',
  XRAY_LLM_API_KEY: 'dummy-llm-api-key-1460',
  XRAY_GOVERNANCE_LLM_API_KEY: 'dummy-governance-llm-api-key-1460',
  XRAY_JWT_SECRET: 'dummy-jwt-secret-1460',
  XRAY_ENCRYPTION_KEY: 'dummy-encryption-key-1460',
  XRAY_RELOAD_TOKEN: 'dummy-reload-token-1460',
  DYNAMO_RECEIPT_KEY: 'dummy-dynamo-receipt-key-1460',
  GITHUB_TOKEN: 'dummy-github-token-1460',
  GH_TOKEN: 'dummy-gh-token-1460',
  AWS_SECRET_ACCESS_KEY: 'dummy-aws-secret-1460',
  OPENAI_API_KEY: 'dummy-openai-key-1460',
  DATABASE_URL: 'postgres://dummy:dummy-db-1460@localhost/db',
  SEAT_KEY: 'dummy-seat-key-1460',
};

const NON_SECRET_VARS: Record<string, string> = {
  XRAY_ROOT: '/tmp/xray-root-1460',
  XRAY_CONFIG_DIR: '/tmp/xray-config-1460',
  XRAY_DEV_PATH: '/tmp/xray-dev-1460',
  XRAY_LOG_LEVEL: 'debug',
  XRAY_LOGGING_ENABLED: 'true',
  XRAY_LOCAL_MODE: '1',
  XRAY_GOVERNANCE_IN_PROCESS: '1',
  XRAY_LLM_ENDPOINT: 'https://llm.example.test/v1',
  XRAY_LLM_MODEL: 'test-model',
  GOVERNANCE_ENDPOINT: 'https://governance.example.test',
};

const UNKNOWN_VARS: Record<string, string> = {
  DYNAMO_SOLAR_URL: 'https://example.test/solar',
  XRAY_FUTURE_TOKEN: 'dummy-future-token-1460',
  NODE_OPTIONS: '--no-warnings',
  NODE_PATH: '/tmp/hijack-node-path-1460',
};

const HTTP_TRANSPORT_VARS: Record<string, string> = {
  MCP_PORT: '3100',
  MCP_HOST: '127.0.0.1',
  MCP_ALLOWED_HOSTS: 'localhost',
};

let pkgRoot = '';
let cli = '';

beforeAll(() => {
  mkdirSync(TMP_BASE, { recursive: true });
  pkgRoot = mkdtempSync(path.join(TMP_BASE, 'cli-mcp-env-1460-'));
  const outDir = path.join(pkgRoot, 'dist');
  const tsc = spawnSync(
    process.execPath,
    [
      path.join(root, 'node_modules', 'typescript', 'bin', 'tsc'),
      '-p', path.join(root, 'tsconfig.json'),
      '--outDir', outDir,
      '--declaration', 'false',
      '--incremental', 'false',
    ],
    { cwd: root, encoding: 'utf8', timeout: 240000 },
  );
  if (tsc.status !== 0) {
    throw new Error('tsc failed: ' + tsc.stdout + tsc.stderr);
  }
  writeFileSync(path.join(pkgRoot, 'package.json'), JSON.stringify({ name: 'xray-cli-mcp-env-probe', version: '0.0.0-test', type: 'module' }));
  symlinkSync(path.join(root, 'node_modules'), path.join(pkgRoot, 'node_modules'), 'dir');
  cli = path.join(outDir, 'cli', 'index.js');
  if (!existsSync(cli)) throw new Error('compiled CLI missing at ' + cli);

  const probe = 'process.stdout.write("ENVPROBE:" + JSON.stringify(process.env) + "\\n");';
  for (const rel of Object.values(SERVER_ENTRIES)) {
    const target = path.join(pkgRoot, rel);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, probe);
  }
}, 300000);

afterAll(() => {
  if (pkgRoot) rmSync(pkgRoot, { recursive: true, force: true });
});

function runMcp(server: string, extraEnv: Record<string, string>): Record<string, string> {
  const result = spawnSync(process.execPath, [cli, 'mcp', server], {
    cwd: pkgRoot,
    encoding: 'utf8',
    timeout: 60000,
    env: { ...process.env, ...extraEnv },
    input: '',
  });
  const line = (result.stdout || '').split('\n').find((l) => l.startsWith('ENVPROBE:'));
  if (!line) {
    throw new Error(`probe output missing for ${server} (status ${result.status}): ${result.stdout} ${result.stderr}`);
  }
  return JSON.parse(line.slice('ENVPROBE:'.length)) as Record<string, string>;
}

describe('0xray mcp <server> env isolation (#1460)', () => {
  it('strips ambient parent secrets from every spawned CLI MCP child', () => {
    for (const server of ALL_SERVERS) {
      const env = runMcp(server, { ...SECRET_VARS, ...NON_SECRET_VARS });
      for (const [key, value] of Object.entries(SECRET_VARS)) {
        if (server === 'governance' && key === 'GOVERNANCE_API_KEY') continue;
        expect(env[key], `${key} must not reach CLI MCP child "${server}"`).toBeUndefined();
        expect(JSON.stringify(env).includes(value), `value of ${key} leaked to "${server}"`).toBe(false);
      }
    }
  });

  it('still forwards allowlisted non-secret runtime vars and PATH', () => {
    for (const server of ALL_SERVERS) {
      const env = runMcp(server, { ...SECRET_VARS, ...NON_SECRET_VARS });
      for (const [key, value] of Object.entries(NON_SECRET_VARS)) {
        expect(env[key], `${key} should reach CLI MCP child "${server}"`).toBe(value);
      }
      expect(env.PATH ?? env.Path).toBe(process.env.PATH ?? process.env.Path);
    }
  });

  it('drops unknown and loader-injection vars from the parent env', () => {
    for (const server of ALL_SERVERS) {
      const env = runMcp(server, UNKNOWN_VARS);
      for (const key of Object.keys(UNKNOWN_VARS)) {
        expect(env[key], `${key} is not allowlisted for "${server}"`).toBeUndefined();
      }
    }
  });

  it('keeps the governance per-server opt-in (GOVERNANCE_API_KEY, HTTP transport) on governance only', () => {
    const gov = runMcp('governance', { ...SECRET_VARS, ...HTTP_TRANSPORT_VARS });
    expect(gov.GOVERNANCE_API_KEY).toBe(SECRET_VARS.GOVERNANCE_API_KEY);
    expect(gov.MCP_PORT).toBe('3100');
    expect(gov.MCP_HOST).toBe('127.0.0.1');
    expect(gov.MCP_ALLOWED_HOSTS).toBe('localhost');
    expect(gov.XRAY_FORCE_MCP_GOVERNANCE).toBe('true');
    expect(gov.XRAY_API_KEY).toBeUndefined();

    const skills = runMcp('skills', { ...SECRET_VARS, ...HTTP_TRANSPORT_VARS });
    expect(skills.MCP_PORT).toBe('3100');
    expect(skills.MCP_HOST).toBe('127.0.0.1');
    expect(skills.GOVERNANCE_API_KEY).toBeUndefined();

    for (const server of ALL_SERVERS.filter((s) => s !== 'governance')) {
      const env = runMcp(server, { ...SECRET_VARS, ...HTTP_TRANSPORT_VARS });
      expect(env.GOVERNANCE_API_KEY, `GOVERNANCE_API_KEY must not reach "${server}"`).toBeUndefined();
    }
  });
});
