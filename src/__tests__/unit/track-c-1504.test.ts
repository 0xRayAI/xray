import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const disciplineId = '0xray-exo-merkle-discipline';
let tmp: string;
let project: string;

function put(root: string, rel: string, content: string | object) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
}
function json(root: string, rel: string): any {
  return JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
}
function load(rel: string): Promise<any> {
  const file = path.join(repo, rel);
  return import(/* @vite-ignore */ pathToFileURL(file).href);
}
function env(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const e: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: path.join(tmp, 'home'),
    GROK_WORKSPACE_ROOT: project,
    XRAY_ROOT: repo,
    XRAY_AI_PATH: repo,
    ...extra,
  };
  for (const k of ['LIVE_URL', 'SEAT_KEY', 'CLAUDE_PROJECT_DIR', 'TOOL_NAME', 'GROK_SESSION_ID']) delete e[k];
  return e;
}
function run(rel: string, input: string) {
  return spawnSync(process.execPath, [path.join(repo, rel)], {
    cwd: project,
    input,
    encoding: 'utf8',
    timeout: 20000,
    env: env(),
  });
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'track-c-1504-'));
  project = path.join(tmp, 'project');
  fs.mkdirSync(path.join(tmp, 'home'));
  fs.mkdirSync(path.join(project, '.xray', 'state'), { recursive: true });
  fs.mkdirSync(path.join(project, 'src'));
  for (const f of ['a.ts', 'b.ts']) fs.writeFileSync(path.join(project, 'src', f), 'export const x = 1;\n');
});
afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('#1504 layer DAG across the three core subsystems', () => {
  const subsystems: Array<[string, string]> = [
    ['src/inference/cycle.ts', 'inference'],
    ['src/governance/policy.ts', 'governance'],
    ['src/integrations/governance/client.ts', 'governance'],
    ['src/enforcement/enforce.ts', 'governance'],
    ['src/core/features-config.ts', 'governance'],
    ['src/nucleus/delegation-gate.ts', 'governance'],
    ['src/nucleus/kernel.ts', 'autonomous-engine'],
    ['src/delegation/router.ts', 'autonomous-engine'],
    ['src/orchestrator/loop.ts', 'autonomous-engine'],
  ];

  function dag(edges: Array<[string, string]>) {
    const root = path.join(tmp, 'dag');
    fs.mkdirSync(root, { recursive: true });
    put(root, 'scripts/layer-dag-layers.json', json(repo, 'scripts/layer-dag-layers.json'));
    for (const [from, to] of edges) {
      let spec = path.relative(path.dirname(from), to).split(path.sep).join('/').replace(/\.ts$/, '.js');
      if (!spec.startsWith('.')) spec = './' + spec;
      put(root, from, "import '" + spec + "';\nexport const value = 1;\n");
      if (!fs.existsSync(path.join(root, to))) put(root, to, 'export const target = 1;\n');
    }
    const r = spawnSync(process.execPath, [path.join(repo, 'scripts/check-layer-dag.mjs'), '--root', root], {
      cwd: root, encoding: 'utf8', env: env(),
    });
    return { status: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') };
  }

  it('maps every core subsystem, including the governance integration', () => {
    const map = json(repo, 'scripts/layer-dag-layers.json');
    for (const [file, layer] of subsystems) {
      const matches = Object.keys(map)
        .filter((p) => file === p || file.startsWith(p + '/'))
        .sort((a, b) => b.length - a.length);
      expect(map[matches[0]!], file).toBe(layer);
    }
  });

  it.each(subsystems)('rejects lower-layer imports into %s', (file) => {
    const r = dag([['src/utils/base.ts', file]]);
    expect(r.status).toBe(1);
    expect(r.out).toContain('NEW UPWARD IMPORT: src/utils/base.ts -> ' + file);
  });

  it.each(subsystems)('rejects imports from %s into host adapters', (file) => {
    const r = dag([[file, 'src/integrations/claude/pre-tool-use.ts']]);
    expect(r.status).toBe(1);
    expect(r.out).toContain('NEW UPWARD IMPORT: ' + file + ' -> src/integrations/claude/pre-tool-use.ts');
  });

  it('allows governance and its integration client to call each other', () => {
    const r = dag([
      ['src/governance/policy.ts', 'src/integrations/governance/client.ts'],
      ['src/integrations/governance/other.ts', 'src/governance/rules.ts'],
      ['src/integrations/claude/pre-tool-use.ts', 'src/nucleus/delegation-gate.ts'],
    ]);
    expect(r.out).toContain('upward=0');
    expect(r.out).toContain('cycles=0');
    expect(r.status).toBe(0);
  });

  it('fails closed on an unknown layer name', () => {
    const root = path.join(tmp, 'unknown');
    put(root, 'scripts/layer-dag-layers.json', { 'src/inference': 'inferense' });
    put(root, 'src/inference/a.ts', 'export const a = 1;\n');
    const r = spawnSync(process.execPath, [path.join(repo, 'scripts/check-layer-dag.mjs'), '--root', root], {
      cwd: root, encoding: 'utf8', env: env(),
    });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('Unknown layer');
  });
});

const adapters: Array<[string, string]> = [
  ['grok', 'src/integrations/grok/hooks/pre-tool-use.js'],
  ['opencode', 'src/plugin/xray-codex-injection.ts'],
  ['hermes', 'src/integrations/hermes-agent/pre-tool-gate.mjs'],
  ['codex', 'src/integrations/codex/pre-tool-use.mjs'],
  ['claude', 'src/integrations/claude/pre-tool-use.mjs'],
];

describe('#1504 shared fail-closed host pre-tool gate', () => {
  async function adapter(name: string, file: string) {
    if (name === 'opencode') return await import('../../plugin/xray-codex-injection.js') as any;
    return load(file);
  }
  function deps(evaluate: (...args: any[]) => unknown, extra: Record<string, unknown> = {}) {
    return {
      gate: {
        loadDelegationGateFeatures: () => ({ lead_dev_mode: true, auto_chain_delegations: true }),
        evaluatePreToolGate: evaluate,
      },
      loadSpeak: () => ({ lensBeforeResearch: () => null, repertoireRoute: () => null }),
      ...extra,
    };
  }

  it.each(adapters)('%s allows only an explicit allow and preserves denials', async (name, file) => {
    const mod = await adapter(name, file);
    expect(typeof mod.evaluatePreToolGate).toBe('function');
    const ctx = { projectRoot: project, sessionId: 's1' };
    const calls: any[] = [];
    const allowed = await mod.evaluatePreToolGate('Read', { path: 'README.md' }, ctx, deps((...args: any[]) => {
      calls.push(args);
      return { allow: true };
    }));
    expect(allowed.allow).toBe(true);
    expect(calls).toHaveLength(1);

    const denied = await mod.evaluatePreToolGate('Read', {}, ctx, deps(() => ({
      allow: false, reason: 'policy', gate: 'policy-gate',
    })));
    expect(denied).toMatchObject({ allow: false, reason: 'policy', gate: 'policy-gate' });

    for (const invalid of [undefined, null, {}, { allow: 'true' }, { allow: true, decision: 'deny' }]) {
      const r = await mod.evaluatePreToolGate('Read', {}, ctx, deps(() => invalid));
      expect(r.allow).toBe(false);
    }
  });

  it.each(adapters)('%s denies errors, lens failures, and timeouts', async (name, file) => {
    const mod = await adapter(name, file);
    const ctx = { projectRoot: project, sessionId: 's1' };

    const thrown = await mod.evaluatePreToolGate('Read', {}, ctx, deps(() => { throw new Error('boom'); }));
    expect(thrown.allow).toBe(false);

    const rejected = await mod.evaluatePreToolGate('Read', {}, ctx, deps(async () => { throw new Error('async boom'); }));
    expect(rejected.allow).toBe(false);

    const missing = await mod.evaluatePreToolGate('Read', {}, ctx, {
      loadGate: async () => { throw new Error('missing gate'); },
    });
    expect(missing.allow).toBe(false);

    const lens = await mod.evaluatePreToolGate('Read', {}, ctx, deps(() => ({ allow: true }), {
      loadSpeak: () => ({
        lensBeforeResearch: () => { throw new Error('lens failed'); },
        repertoireRoute: () => null,
      }),
    }));
    expect(lens.allow).toBe(false);

    const timeout = await mod.evaluatePreToolGate('Read', {}, ctx, deps(() => new Promise(() => {}), { timeoutMs: 20 }));
    expect(timeout).toMatchObject({ allow: false, gate: 'pre-tool-timeout' });

    const lensTimeout = await mod.evaluatePreToolGate('Read', {}, ctx, deps(() => ({ allow: true }), {
      timeoutMs: 20,
      loadSpeak: () => new Promise(() => {}),
    }));
    expect(lensTimeout).toMatchObject({ allow: false, gate: 'pre-tool-timeout' });

    const malformed = await mod.evaluatePreToolGate('', {}, ctx, deps(() => ({ allow: true })));
    expect(malformed.allow).toBe(false);
  });

  it.each([
    ['grok', 'src/integrations/grok/hooks/pre-tool-use.js'],
    ['claude', 'src/integrations/claude/pre-tool-use.mjs'],
    ['codex', 'src/integrations/codex/pre-tool-use.mjs'],
  ])('%s CLI hook enforces the core gate', (name, file) => {
    const event = (tool: string, input: object) => name === 'grok'
      ? { toolName: tool, toolInput: input, cwd: project, sessionId: 's1' }
      : { hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input, cwd: project, session_id: 's1' };
    const allowed = (r: ReturnType<typeof run>) => {
      if (name === 'grok') return JSON.parse(r.stdout).decision === 'allow';
      return r.status === 0 && JSON.parse(r.stdout).hookSpecificOutput?.permissionDecision !== 'deny';
    };

    const ok = run(file, JSON.stringify(event('Read', { path: 'README.md' })));
    expect(allowed(ok), ok.stdout + ok.stderr).toBe(true);

    const blocked = run(file, JSON.stringify(event('Bash', { command: 'rm -rf /' })));
    expect(allowed(blocked), blocked.stdout + blocked.stderr).toBe(false);
    expect(blocked.stdout).toContain('deny');

    for (const bad of ['', '{bad json', '[]']) {
      const r = run(file, bad);
      expect(allowed(r), bad + ': ' + r.stdout + r.stderr).toBe(false);
    }
  });

  it('normalizes Claude multi-edits and Codex shell and patch inputs', async () => {
    const claude = await load('src/integrations/claude/pre-tool-use.mjs');
    const codex = await load('src/integrations/codex/pre-tool-use.mjs');
    const ctx = { projectRoot: project, sessionId: 's1' };

    const multi = await claude.evaluatePreToolGate('MultiEdit', {
      file_path: path.join(project, 'src/a.ts'),
      edits: [{ old_string: 'x', new_string: 'eval("1")' }],
    }, ctx);
    expect(multi).toMatchObject({ allow: false });

    const shell = await codex.evaluatePreToolGate('exec_command', { cmd: ['bash', '-lc', 'rm -rf /'] }, ctx);
    expect(shell).toMatchObject({ allow: false, gate: 'destructive-shell' });

    const patch = await codex.evaluatePreToolGate('apply_patch', {
      command: '*** Begin Patch\n*** Add File: src/new.ts\n+eval("1")\n*** End Patch',
    }, ctx);
    expect(patch.allow).toBe(false);
  });

  it('Hermes bridge uses the shared gate and rejects host switching', () => {
    const call = (payload: object) => spawnSync(process.execPath, [
      path.join(repo, 'src/integrations/hermes-agent/bridge.mjs'), '--cwd', project,
    ], { cwd: project, input: JSON.stringify(payload), encoding: 'utf8', timeout: 20000, env: env() });

    const ok = call({ command: 'delegation-gate', tool: 'read_file', args: { path: 'README.md' }, host: 'hermes' });
    expect(JSON.parse(ok.stdout).allow, ok.stdout + ok.stderr).toBe(true);
    const blocked = call({ command: 'delegation-gate', tool: 'terminal', args: { command: 'rm -rf /' }, host: 'hermes' });
    expect(JSON.parse(blocked.stdout).allow).toBe(false);
    const switched = call({ command: 'delegation-gate', tool: 'read_file', args: {}, host: 'grok' });
    expect(JSON.parse(switched.stdout)).toMatchObject({ allow: false, gate: 'unknown-host' });
  });

  it('OpenCode plugin blocks destructive commands through the shared gate', async () => {
    const plugin = (await import('../../plugin/xray-codex-injection.js')).default;
    const hooks = await plugin({ directory: project });
    await expect(hooks['tool.execute.before'](
      { tool: 'bash', args: { command: 'rm -rf /' } as any },
      { args: {} } as any,
    )).rejects.toThrow();
  });

  it('host adapters contain no direct calls to the core pre-tool gate', () => {
    const files = [
      'src/integrations/grok/hooks/pre-tool-use.js',
      'src/integrations/cursor/hooks/pre-tool-use.js',
      'src/integrations/hermes-agent/bridge.mjs',
      'src/plugin/xray-codex-injection.ts',
      'src/integrations/openclaw/hooks/pre-tool-gate-runtime.mjs',
      'src/integrations/openclaw/plugin/xray-pre-tool/index.js',
      'src/integrations/openclaw/pre-tool-gate.ts',
      'src/integrations/codex/pre-tool-use.mjs',
      'src/integrations/claude/pre-tool-use.mjs',
    ];
    for (const file of files) {
      const source = fs.readFileSync(path.join(repo, file), 'utf8');
      expect(source, file).toMatch(/host-pre-tool-gate\.mjs|hermes-agent\/pre-tool-gate|\.\/pre-tool-gate\.mjs/);
      expect(source, file).not.toMatch(/\bgate\.evaluatePreToolGate\s*\(/);
    }
  });

  it.each(['claude', 'codex'])('%s blocks with exit code 2 when the shared seam is missing', (name) => {
    const isolated = path.join(tmp, 'isolated', 'src/integrations', name, 'pre-tool-use.mjs');
    fs.mkdirSync(path.dirname(isolated), { recursive: true });
    fs.copyFileSync(path.join(repo, 'src/integrations', name, 'pre-tool-use.mjs'), isolated);
    const r = spawnSync(process.execPath, [isolated], {
      cwd: project, encoding: 'utf8', timeout: 20000, env: env(),
      input: JSON.stringify({ tool_name: 'Read', tool_input: {}, cwd: project }),
    });
    expect(r.status).toBe(2);
    expect(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision).toBe('deny');
  });
});

describe('#1504 disciplines manifest and loader', () => {
  const manifestRel = 'disciplines/' + disciplineId + '/discipline.json';

  async function loader(): Promise<any> {
    return await import(/* @vite-ignore */ pathToFileURL(path.join(repo, 'src/disciplines/loader.ts')).href);
  }
  function fixture(): string {
    const root = path.join(tmp, 'discipline-root');
    fs.cpSync(path.join(repo, 'disciplines'), path.join(root, 'disciplines'), { recursive: true });
    const m = json(repo, manifestRel);
    const files = [
      'package.json',
      ...m.skills,
      ...m.gates.map((g: any) => g.file),
    ];
    for (const f of files) {
      fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
      fs.copyFileSync(path.join(repo, f), path.join(root, f));
    }
    return root;
  }
  function change(root: string, fn: (m: any) => void) {
    const m = json(root, manifestRel);
    fn(m);
    put(root, manifestRel, m);
  }

  it('loads Discipline #1 with constitution, compiled gates, receipt schema, skills, and ownership', async () => {
    const l = await loader();
    const all = l.loadDisciplines();
    expect(all.map((d: any) => d.manifest.id)).toContain(disciplineId);
    const d = l.loadDiscipline(disciplineId);
    expect(d.constitution.length).toBeGreaterThan(0);
    expect(d.manifest.gates.map((g: any) => g.script)).toEqual(expect.arrayContaining(['check:merkle', 'check:dag']));
    expect(d.receiptSchema.required).toEqual(expect.arrayContaining(['head_sha', 'suit_version']));
    expect(d.manifest.ownership.owner).toBe('critic');
    expect(d.skills[0].path).toBe('grok-bot/skills/' + disciplineId + '/SKILL.md');
    expect(d.digest).toMatch(/^[a-f0-9]{64}$/);
    expect(l.loadDiscipline(disciplineId, { expectedDigest: d.digest }).digest).toBe(d.digest);
    expect(() => l.loadDiscipline(disciplineId, { expectedDigest: '0'.repeat(64) })).toThrow(/digest mismatch/);
  });

  it.each([
    ['missing constitution', (m: any) => { delete m.constitution; }],
    ['empty gates', (m: any) => { m.gates = []; }],
    ['missing ownership', (m: any) => { delete m.ownership; }],
    ['missing receipt schema', (m: any) => { delete m.receiptSchema; }],
    ['unknown field', (m: any) => { m.extra = true; }],
    ['mismatched id', (m: any) => { m.id = 'another-discipline'; }],
    ['traversal', (m: any) => { m.constitution = '../outside.md'; }],
    ['absolute path', (m: any) => { m.constitution = '/etc/passwd'; }],
    ['duplicate gates', (m: any) => { m.gates.push({ ...m.gates[0], script: 'check:dag', file: 'scripts/check-layer-dag.mjs' }); }],
    ['unknown gate script', (m: any) => { m.gates[0].script = 'check:missing'; }],
    ['required witness', (m: any) => { m.witness.required = true; }],
    ['blocking witness', (m: any) => { m.witness.mode = 'blocking'; }],
  ])('rejects %s', async (_name, mutate) => {
    const l = await loader();
    const root = fixture();
    change(root, mutate as (m: any) => void);
    expect(() => l.loadDiscipline(disciplineId, { root })).toThrow();
    expect(() => l.loadDisciplines({ root })).toThrow();
  });

  it('rejects symlinks, missing referenced files, and invalid JSON', async () => {
    const l = await loader();
    const root = fixture();
    const constitution = path.join(root, 'disciplines', disciplineId, 'CONSTITUTION.md');
    const original = fs.readFileSync(constitution, 'utf8');
    fs.rmSync(constitution);
    expect(() => l.loadDiscipline(disciplineId, { root })).toThrow(/missing path/);

    const outside = path.join(tmp, 'outside.md');
    fs.writeFileSync(outside, original);
    fs.symlinkSync(outside, constitution);
    expect(() => l.loadDiscipline(disciplineId, { root })).toThrow(/symbolic link/);

    fs.rmSync(constitution);
    fs.writeFileSync(constitution, original);
    fs.writeFileSync(path.join(root, manifestRel), '{');
    expect(() => l.loadDiscipline(disciplineId, { root })).toThrow(/invalid JSON/);
    expect(() => l.loadDiscipline('../outside', { root })).toThrow(/invalid discipline id/);
  });

  it('validates receipts independently of optional record-only witness data', async () => {
    const l = await loader();
    const d = l.loadDiscipline(disciplineId);
    const sha = 'a'.repeat(40);
    const receipt = {
      schema: '0xray-discipline-receipt-v1',
      discipline: disciplineId,
      discipline_digest: d.digest,
      head_sha: sha,
      suit_version: '5',
      seat: 'forge',
      ci: 'green',
      review: { seat: 'critic', decision: 'PASS', head_sha: sha },
      gates: d.manifest.gates.map((g: any) => ({ id: g.id, status: 'PASS' })),
    };
    expect(d.manifest.witness).toMatchObject({ required: false, mode: 'record-only' });
    expect(l.validateDisciplineReceipt(d, receipt, { headSha: sha })).toMatchObject({
      valid: true, errors: [], witness: { mode: 'record-only', present: false },
    });
    for (const witness of [{ signature: 'signed' }, null, 'unavailable']) {
      expect(l.validateDisciplineReceipt(d, { ...receipt, witness })).toMatchObject({
        valid: true, witness: { mode: 'record-only', present: true, record: witness },
      });
    }
    expect(l.validateDisciplineReceipt(d, { ...receipt, ci: 'red' }).valid).toBe(false);
    expect(l.validateDisciplineReceipt(d, { ...receipt, gates: [] }).valid).toBe(false);
    expect(l.validateDisciplineReceipt(d, receipt, { headSha: 'b'.repeat(40) }).valid).toBe(false);
    expect(l.validateDisciplineReceipt(d, {
      ...receipt, review: { seat: 'critic', decision: 'PASS', head_sha: 'b'.repeat(40) },
    }).valid).toBe(false);
  });
});
