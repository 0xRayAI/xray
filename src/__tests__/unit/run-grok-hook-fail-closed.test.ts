import { describe, expect, it } from 'vitest';
import { spawnSync } from 'child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.join(__dirname, '../../..');
const DENY = '{"decision":"deny","reason":"0xRay pre-tool gate failed to load"}';

type Run = { status: number | null; stdout: string; stderr: string };

/**
 * Builds an isolated package root holding only the launcher, plus optional
 * hook files under src/integrations/grok/hooks (dist is absent, as after prebuild).
 */
function withLauncher(hooks: Record<string, string>, fn: (run: (...args: string[]) => Run) => void) {
  const root = mkdtempSync(path.join(tmpdir(), 'xray-hook-fail-closed-'));
  const launcherDir = path.join(root, 'scripts', 'mjs');
  const launcher = path.join(launcherDir, 'run-grok-hook.mjs');
  try {
    mkdirSync(launcherDir, { recursive: true });
    copyFileSync(path.join(packageRoot, 'scripts', 'mjs', 'run-grok-hook.mjs'), launcher);
    const hooksDir = path.join(root, 'src', 'integrations', 'grok', 'hooks');
    mkdirSync(hooksDir, { recursive: true });
    for (const [name, body] of Object.entries(hooks)) writeFileSync(path.join(hooksDir, name), body);
    fn((...args: string[]) => {
      const res = spawnSync(process.execPath, [launcher, ...args], { encoding: 'utf8', input: '{}' });
      return { status: res.status, stdout: res.stdout, stderr: res.stderr };
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const THROWING = 'throw new Error("boom");\n';

describe('run-grok-hook fail-closed gate events (#1481)', () => {
  it('denies pre_tool_use when the hook file is missing', () => {
    withLauncher({}, (run) => {
      const res = run('pre-tool-use.js');
      expect(res.status).toBe(0);
      expect(res.stdout.trim()).toBe(DENY);
      expect(res.stdout).not.toContain('"allow"');
    });
  });

  it('denies pre_tool_use when the hook throws while loading', () => {
    withLauncher({ 'pre-tool-use.js': THROWING }, (run) => {
      const res = run('pre-tool-use.js');
      expect(res.status).toBe(0);
      expect(res.stdout.trim()).toBe(DENY);
      expect(res.stdout).not.toContain('"allow"');
    });
  });

  it('denies pre_tool_use when the hook has a syntax error', () => {
    withLauncher({ 'pre-tool-use.js': 'export const = ;\n' }, (run) => {
      const res = run('pre-tool-use.js');
      expect(res.status).toBe(0);
      expect(res.stdout.trim()).toBe(DENY);
    });
  });

  it('denies other non-session gate events (post_tool_use, unknown hook) when missing', () => {
    withLauncher({}, (run) => {
      for (const args of [['post-tool-use.js'], ['gone.js'], []]) {
        const res = run(...args);
        expect(res.status).toBe(0);
        expect(res.stdout.trim()).toBe(DENY);
      }
    });
  });

  it('denies a non-session hook that throws while loading', () => {
    withLauncher({ 'post-tool-use.js': THROWING }, (run) => {
      const res = run('post-tool-use.js');
      expect(res.status).toBe(0);
      expect(res.stdout.trim()).toBe(DENY);
    });
  });
});

describe('run-grok-hook keeps session lifecycle fail-open (#1481)', () => {
  const sessionInvocations: string[][] = [
    ['session-start.js'], // SessionStart (no --hook-event flag)
    ['session-start.js', '--hook-event=stop'], // Stop
    ['--hook-event=user_prompt_submit'],
    ['--hook-event=pre_compact'],
    ['--hook-event=post_compact'],
    ['session-start.js', '--hook-event=session_start'],
  ];

  it('prints {} with a stderr warning when a session hook is missing', () => {
    withLauncher({}, (run) => {
      for (const args of sessionInvocations) {
        const res = run(...args);
        expect(res.status, args.join(' ')).toBe(0);
        expect(res.stdout.trim(), args.join(' ')).toBe('{}');
        expect(res.stdout).not.toContain('deny');
        expect(res.stderr, args.join(' ')).toMatch(/0xRay/);
      }
    });
  });

  it('prints {} with a stderr warning when a session hook throws while loading', () => {
    withLauncher({ 'session-start.js': THROWING }, (run) => {
      for (const args of sessionInvocations) {
        const res = run(...args);
        expect(res.status, args.join(' ')).toBe(0);
        expect(res.stdout.trim(), args.join(' ')).toBe('{}');
        expect(res.stderr, args.join(' ')).toMatch(/0xRay/);
      }
    });
  });
});

describe('run-grok-hook happy path (#1481)', () => {
  it('passes the gate decision through unchanged from a working pre-tool hook', () => {
    withLauncher(
      {
        'pre-tool-use.js':
          'process.stdout.write(\'{"decision":"deny","reason":"gate"}\\n\');\nprocess.exit(0);\n',
      },
      (run) => {
        const res = run('pre-tool-use.js');
        expect(res.status).toBe(0);
        expect(res.stdout.trim()).toBe('{"decision":"deny","reason":"gate"}');
      },
    );
    withLauncher(
      {
        'pre-tool-use.js': 'process.stdout.write(\'{"decision":"allow"}\\n\');\nprocess.exit(0);\n',
      },
      (run) => {
        const res = run('pre-tool-use.js');
        expect(res.status).toBe(0);
        expect(res.stdout.trim()).toBe('{"decision":"allow"}');
      },
    );
  });

  it('runs a working session hook and forwards --hook-event', () => {
    withLauncher(
      {
        'session-start.js':
          'const flag = process.argv.find((a) => String(a).startsWith("--hook-event="));\n' +
          'process.stdout.write(JSON.stringify({ flag: flag || "" }) + "\\n");\nprocess.exit(0);\n',
      },
      (run) => {
        const start = run('session-start.js');
        expect(start.status).toBe(0);
        expect(start.stdout.trim()).toBe('{"flag":""}');
        const prompt = run('--hook-event=user_prompt_submit');
        expect(prompt.status).toBe(0);
        expect(prompt.stdout.trim()).toBe('{"flag":"--hook-event=user_prompt_submit"}');
      },
    );
  });

  it('runs the real shipped pre-tool-use hook from src', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'xray-hook-real-'));
    try {
      const launcherDir = path.join(root, 'scripts', 'mjs');
      mkdirSync(launcherDir, { recursive: true });
      const launcher = path.join(launcherDir, 'run-grok-hook.mjs');
      copyFileSync(path.join(packageRoot, 'scripts', 'mjs', 'run-grok-hook.mjs'), launcher);
      const hooksDir = path.join(root, 'src', 'integrations', 'grok', 'hooks');
      mkdirSync(hooksDir, { recursive: true });
      // Run the real launcher in place so it resolves the shipped hook from this package.
      const res = spawnSync(
        process.execPath,
        [path.join(packageRoot, 'scripts', 'mjs', 'run-grok-hook.mjs'), 'pre-tool-use.js'],
        {
          encoding: 'utf8',
          input: JSON.stringify({ toolName: 'read_file', toolInput: { path: 'README.md' }, cwd: root }),
          cwd: root,
          env: { ...process.env, XRAY_HOOK_ACTIVITY: '0' },
        },
      );
      expect(res.status).toBe(0);
      const line = res.stdout.trim().split('\n').filter(Boolean).pop() || '';
      const parsed = JSON.parse(line);
      expect(['allow', 'deny']).toContain(parsed.decision);
      expect(parsed.reason).not.toBe('0xRay pre-tool gate failed to load');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
