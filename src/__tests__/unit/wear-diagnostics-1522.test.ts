import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runDoctor } from '../../cli/commands/doctor.js';
import { CONSUMER_WEAR_PATHS, VALIDATE_PACK_PATHS, collectValidateReport } from '../../cli/commands/validate.js';

const requireCjs = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const legacy = (script = 'pre-tool-use.js') =>
  'XRAY_AI_PATH="/tmp" node node_modules/0xray/dist/integrations/cursor/hooks/' + script;

let work: string;
let env: NodeJS.ProcessEnv;

function put(file: string, body: string = '{}\n') {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
}
function putJson(file: string, value: unknown) {
  put(file, JSON.stringify(value, null, 2) + '\n');
}
function run(cmd: string, args: string[], cwd = work) {
  return spawnSync(cmd, args, { cwd, env, encoding: 'utf8', timeout: 30000, maxBuffer: 16 * 1024 * 1024 });
}
function git(dir: string, ...args: string[]) {
  const r = run('git', args, dir);
  if (r.status !== 0) throw new Error(r.stderr || String(r.error));
  return r.stdout;
}
function consumer(name: string, isGit = false) {
  const dir = path.join(work, name);
  const pkg = path.join(dir, 'node_modules', '0xray');
  putJson(path.join(dir, 'package.json'), { name: 'consumer' });
  putJson(path.join(pkg, 'package.json'), { name: '0xray', version: '0.0.0' });
  const src = path.join(repoRoot, 'src/integrations/cursor/hooks');
  const dest = path.join(pkg, 'dist/integrations/cursor/hooks');
  fs.mkdirSync(dest, { recursive: true });
  for (const file of fs.readdirSync(src)) {
    if (file.endsWith('.sh') || file === 'hooks.json') {
      fs.copyFileSync(path.join(src, file), path.join(dest, file));
    }
  }
  if (isGit) git(dir, 'init', '-q');
  return dir;
}
function wear(dir: string) {
  const code = [
    'const [bridge,target]=process.argv.slice(1);',
    'const path=require("path");',
    'try{require(bridge).wearCursorHooks(target,path.join(target,"node_modules","0xray"),(...a)=>{if(a[2]==="warn")console.error(JSON.stringify(a));},{suit:false});}',
    'catch(e){console.error(String(e.message||e));process.exit(1);}',
  ].join('');
  return run(process.execPath, ['-e', code, path.join(repoRoot, 'scripts/node/install-bridges.cjs'), dir], dir);
}
function parseJsonc(text: string): any {
  const parser = requireCjs(path.join(repoRoot, 'scripts/node/cursor-legacy-hooks.cjs'));
  return JSON.parse(parser.stripJsonComments(text));
}
function wearSuit(dir: string) {
  putJson(path.join(dir, '.xray/features.json'), {});
  for (const name of ['mill', 'inspect']) put(path.join(dir, '.opencode/skills', name, 'SKILL.md'), '# skill\n');
  putJson(path.join(dir, 'node_modules/0xray/vendor/@0xray/repertoire/package.json'), {
    name: '@0xray/repertoire', version: '0.2.9',
  });
  for (const rel of VALIDATE_PACK_PATHS) {
    const file = path.join(dir, 'node_modules/0xray', rel);
    if (!fs.existsSync(file)) put(file);
  }
  for (const rel of CONSUMER_WEAR_PATHS) {
    if (rel.startsWith('.cursor/')) continue;
    const file = path.join(dir, rel);
    if (!fs.existsSync(file)) put(file);
  }
}
function wearDetail(dir: string) {
  return collectValidateReport(dir).checks.find((c) => c.id === 'consumer-wear')?.detail || '';
}

beforeEach(() => {
  work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'xray-1522-')));
  const home = path.join(work, 'home');
  fs.mkdirSync(home);
  env = { ...process.env, HOME: home, USERPROFILE: home, FOUNDRY_MACHINE_HOME: home, GIT_CONFIG_NOSYSTEM: '1' };
  for (const key of ['CURSOR_PROJECT_DIR', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'XRAY_SEAT']) delete env[key];
});
afterEach(() => {
  fs.rmSync(work, { recursive: true, force: true });
});

describe('wear and diagnostics (#1522)', { timeout: 30000 }, () => {
  it.each([false, true])('migrates legacy JSONC and preserves custom hooks and comments (git=%s)', (isGit) => {
    const dir = consumer('project', isGit);
    const file = path.join(dir, '.cursor/hooks.json');
    const custom = { command: './custom.sh', timeout: 7 };
    const original = [
      '// keep header',
      '{',
      '  "version": 1,',
      '  "metadata": { "url": "https://example.invalid/a//b" },',
      '  "hooks": {',
      '    "preToolUse": [',
      '      ' + JSON.stringify(custom) + ',',
      '      { /* keep inside legacy */ "command": ' + JSON.stringify(legacy()) + ' }',
      '    ],',
      '    "preCompact": [{ "command": "./other-custom.sh" }],',
      '    "stop": [{ "command": "./stop.sh" }] /* keep stop */',
      '  }',
      '}',
      '// keep footer',
      '',
    ].join('\n');
    put(file, original);

    const r = wear(dir);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const text = fs.readFileSync(file, 'utf8');
    for (const comment of ['// keep header', '/* keep inside legacy */', '/* keep stop */', '// keep footer']) {
      expect(text).toContain(comment);
    }
    const doc = parseJsonc(text);
    expect(doc.metadata).toEqual({ url: 'https://example.invalid/a//b' });
    expect(doc.hooks.preToolUse[0]).toEqual(custom);
    expect(doc.hooks.preToolUse).toHaveLength(2);
    expect(doc.hooks.preToolUse[1].failClosed).toBe(true);
    expect(doc.hooks.preCompact[0]).toEqual({ command: './other-custom.sh' });
    expect(doc.hooks.stop).toEqual([{ command: './stop.sh' }]);
    expect(JSON.stringify(doc)).not.toContain('XRAY_AI_PATH=');
    expect(fs.readFileSync(path.join(dir, '.xray/state/cursor-hook-wear/hooks.json.legacy-before'), 'utf8')).toBe(original);

    const again = wear(dir);
    expect(again.status, again.stdout + again.stderr).toBe(0);
    expect(again.stderr).not.toContain('workspace fasten skipped');
    expect(fs.readFileSync(file, 'utf8')).toBe(text);
  });

  it('deduplicates legacy JSONC entries outside git without losing adjacent comments', () => {
    const dir = consumer('duplicates');
    const file = path.join(dir, '.cursor/hooks.json');
    const l = JSON.stringify({ command: legacy() });
    const custom = JSON.stringify({ command: './custom.sh' });
    const variants = [
      [l, l, custom],
      [custom, l, l],
      [l, custom, l],
      [JSON.stringify({ command: '.cursor/hooks/pre-tool-use.sh' }), l],
    ];
    for (const entries of variants) {
      fs.rmSync(path.join(dir, '.xray'), { recursive: true, force: true });
      const original = '{"version":1,"hooks":{"preToolUse":[' +
        entries.join(', /* separator */ ') + ']}} /* end */\n';
      put(file, original);
      const r = wear(dir);
      expect(r.status, r.stdout + r.stderr).toBe(0);
      const text = fs.readFileSync(file, 'utf8');
      const doc = parseJsonc(text);
      expect(JSON.stringify(doc)).not.toContain('XRAY_AI_PATH=');
      expect(doc.hooks.preToolUse.filter((e: any) => e.command === '.cursor/hooks/pre-tool-use.sh')).toEqual([
        { command: '.cursor/hooks/pre-tool-use.sh', failClosed: true },
      ]);
      if (entries.includes(custom)) expect(doc.hooks.preToolUse).toContainEqual({ command: './custom.sh' });
      expect(text.match(/\/\* separator \*\//g)).toHaveLength(entries.length - 1);
      expect(text).toContain('/* end */');
    }
  });

  it.each([
    ['modified command', JSON.stringify({ command: legacy() + ' && ./custom.sh' })],
    ['modified fields', JSON.stringify({ command: legacy(), matcher: 'Shell' })],
    ['disabled failClosed', JSON.stringify({ command: legacy(), failClosed: false })],
  ])('refuses non-git JSONC with %s and writes nothing', (_name, entry) => {
    const dir = consumer('refused');
    const file = path.join(dir, '.cursor/hooks.json');
    const original = '// user\n{"version":1,"hooks":{"preToolUse":[' + entry + ']}}\n';
    put(file, original);
    const r = wear(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('user-modified legacy');
    expect(fs.readFileSync(file, 'utf8')).toBe(original);
    expect(fs.existsSync(path.join(dir, '.cursor/hooks'))).toBe(false);
    expect(fs.existsSync(path.join(dir, '.xray/state/cursor-hook-wear'))).toBe(false);
  });

  it('refuses duplicate keys, symlinks, and changes since the last non-git wear', () => {
    const dir = consumer('unsafe');
    const file = path.join(dir, '.cursor/hooks.json');
    const entry = JSON.stringify({ command: legacy() });
    const duplicate = '/* c */ {"hooks":{"preToolUse":[],"preToolUse":[' + entry + ']}}';
    put(file, duplicate);
    expect(wear(dir).status).not.toBe(0);
    expect(fs.readFileSync(file, 'utf8')).toBe(duplicate);

    fs.rmSync(file);
    const outside = path.join(work, 'outside.json');
    const original = '/* c */ {"hooks":{"preToolUse":[' + entry + ']}}';
    put(outside, original);
    fs.symlinkSync(outside, file);
    expect(wear(dir).status).not.toBe(0);
    expect(fs.readFileSync(outside, 'utf8')).toBe(original);

    fs.rmSync(file);
    put(file, original);
    expect(wear(dir).status).toBe(0);
    const changed = '/* new user comment */\n' + original;
    put(file, changed);
    const r = wear(dir);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('differs from the last wear');
    expect(fs.readFileSync(file, 'utf8')).toBe(changed);
  });

  it('distinguishes installed Cursor hooks from skipped git hooks in doctor and validate', () => {
    const dir = consumer('diagnostics');
    wearSuit(dir);
    expect(runDoctor(dir).text).toContain('Cursor hooks not installed; git hooks skipped (non-git directory)');
    expect(wearDetail(dir)).toContain('Cursor hooks not installed; git hooks skipped (non-git directory)');

    put(path.join(dir, '.cursor/hooks.json'), '// hooks\n{"version":1,"hooks":{"preToolUse":[{"command":".cursor/hooks/pre-tool-use.sh","failClosed":true}]}}\n');
    const doctor = runDoctor(dir).text;
    const validation = wearDetail(dir);
    for (const text of [doctor, validation]) {
      expect(text).toContain('Cursor hooks installed (.cursor/hooks.json)');
      expect(text).toContain('git hooks skipped (non-git directory)');
      expect(text).not.toMatch(/(^|[^t] )hooks skipped because/);
      expect(text).not.toContain('no git: hooks skipped');
    }

    put(path.join(dir, '.cursor/hooks.json'), 'not json');
    expect(runDoctor(dir).text).toContain('Cursor hooks could not be read from .cursor/hooks.json');
    expect(wearDetail(dir)).not.toContain('Cursor hooks installed');

    git(dir, 'init', '-q');
    expect(runDoctor(dir).text).toMatch(/^worn$/m);
    expect(wearDetail(dir)).not.toContain('git hooks skipped');
  });

  it('does not warn about the MCP configuration created by wear but still warns about conflicts', () => {
    const dir = consumer('mcp');
    wearSuit(dir);
    put(path.join(dir, 'node_modules/0xray/scripts/node/mcp-launch.cjs'));
    put(path.join(dir, 'node_modules/0xray/dist/cli/index.js'));
    put(path.join(dir, 'node_modules/0xray/scripts/mjs/run-goggles-mcp.mjs'));
    put(path.join(dir, 'node_modules/0xray/vendor/@0xray/repertoire/dist/mcp/server.js'));
    const file = path.join(dir, '.mcp.json');
    fs.rmSync(file, { force: true });
    const wiring = requireCjs(path.join(repoRoot, 'scripts/node/bridge-mcp-wiring.cjs'));
    wiring.deployPortableProjectMcpJson(dir);
    const generated = fs.readFileSync(file, 'utf8');
    expect(Object.keys(JSON.parse(generated).mcpServers)).toHaveLength(9);

    const good = runDoctor(dir).text;
    expect(good).not.toContain('may conflict with framework');
    expect(good).toContain('framework MCP servers installed by wear');
    expect(fs.readFileSync(file, 'utf8')).toBe(generated);

    const conflict = JSON.parse(generated);
    conflict.mcpServers['xray-governance'] = { command: './other-server', args: [] };
    putJson(file, conflict);
    expect(runDoctor(dir).text).toContain('may conflict with framework');

    const foreign = JSON.parse(generated);
    foreign.mcpServers['xray-skills'].env.XRAY_ROOT = path.join(work, 'elsewhere');
    putJson(file, foreign);
    expect(runDoctor(dir).text).toContain('may conflict with framework');

    put(file, '{invalid');
    expect(runDoctor(dir).text).toContain('may conflict with framework');
  });

  it('aligns seat-doctor repertoire counts with the station and explains their source', () => {
    const dir = consumer('repertoire');
    const rep = path.join(dir, 'node_modules/@0xray/repertoire');
    const signals = (n: number) => ({ signals: Array.from({ length: n }, (_, i) => ({ name: 'signal-' + i })) });
    putJson(path.join(rep, 'package.json'), { name: '@0xray/repertoire', version: '0.2.9' });
    put(path.join(rep, 'dist/provider/memory-routing-provider.js'), '');
    putJson(path.join(rep, 'data/curated_signals.json'), signals(8));
    putJson(path.join(dir, '.xray/features.json'), {
      memory_routing: { enabled: true, provider: 'repertoire', config: { signalsPath: 'node_modules/@0xray/repertoire/data/curated_signals.json' } },
    });
    const seat = requireCjs(path.join(repoRoot, 'grok-bot/lib/seat-doctor.cjs'));
    const station = requireCjs(path.join(repoRoot, 'src/integrations/hooks/station-hook-runtime.cjs'));
    const diagnose = () => seat.diagnoseSeat({ cwd: dir, home: env.HOME, env: {} });

    expect(diagnose().repertoire.signals).toBe(8);
    expect(seat.formatDoctor(diagnose())).toContain('8 signals (packaged)');

    putJson(path.join(dir, 'custom-signals.json'), signals(3));
    putJson(path.join(dir, '.xray/features.json'), {
      memory_routing: { enabled: true, provider: 'repertoire', config: { signalsPath: 'custom-signals.json' } },
    });
    expect(diagnose().repertoire.signals).toBe(3);
    expect(station.buildRepertoireResume(dir)).toContain('3 signals');

    putJson(path.join(dir, '.xray/state/repertoire/curated_signals.json'), signals(52));
    const report = diagnose();
    expect(report.repertoire.signals).toBe(52);
    expect(report.repertoire.packagedSignals).toBe(8);
    expect(station.buildRepertoireResume(dir)).toContain('52 signals');
    expect(seat.formatDoctor(report)).toContain('52 signals (.xray/state/repertoire/curated_signals.json; 8 packaged signals)');
  });

  it('deduplicates bridge warnings per file and destination while retaining distinct warnings', () => {
    const dir = consumer('bridges');
    const home = env.HOME as string;
    const other = path.join(work, 'other');
    const third = path.join(work, 'third');
    const servers: Record<string, unknown> = {};
    for (let i = 0; i < 7; i++) servers['server-' + i] = { env: { XRAY_ROOT: other } };
    servers.distinct = { env: { XRAY_ROOT: third } };
    servers.local = { env: { XRAY_ROOT: dir } };
    const grok = path.join(home, '.grok/plugins/0xray/.mcp.json');
    const hermes = path.join(home, '.hermes/plugins/xray-hermes/.mcp.json');
    putJson(grok, { mcpServers: servers });
    putJson(hermes, { mcpServers: { one: { env: { XRAY_ROOT: other } } } });

    const seat = requireCjs(path.join(repoRoot, 'grok-bot/lib/seat-doctor.cjs'));
    const report = seat.diagnoseSeat({ cwd: dir, home, env: {} });
    expect(report.bridges.status).toBe('warn');
    expect(report.bridges.hits).toEqual([
      { file: grok, root: other },
      { file: grok, root: third },
      { file: hermes, root: other },
    ]);
    const text: string = seat.formatDoctor(report);
    expect(text.split(grok + ' -> ' + other)).toHaveLength(2);
    expect(text).toContain(grok + ' -> ' + third);
    expect(text).toContain(hermes + ' -> ' + other);
  });

  it('lists a bounded set of dirty files when refusing to cut a hotpack', () => {
    const dir = path.join(work, 'source');
    fs.mkdirSync(dir);
    git(dir, 'init', '-q');
    putJson(path.join(dir, 'package.json'), { name: '0xray', version: '1.0.0' });
    put(path.join(dir, 'old name.txt'), 'rename me\n');
    put(path.join(dir, 'tracked.txt'), 'original\n');
    git(dir, 'add', '-A');
    git(dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false',
      '-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'fixture');
    git(dir, 'mv', 'old name.txt', 'new name.txt');
    put(path.join(dir, 'tracked.txt'), 'changed\n');
    put(path.join(dir, 'nested/untracked.txt'), 'new\n');

    const out = path.join(work, 'out');
    const cut = () => run(process.execPath, [path.join(repoRoot, 'scripts/node/hotpack.cjs'), 'cut', '--dir', dir, '--out', out], dir);
    const first = cut();
    expect(first.status).not.toBe(0);
    const message = first.stdout + first.stderr;
    expect(message).toContain('dirty tree');
    expect(message).toContain('old name.txt -> new name.txt');
    expect(message).toContain('tracked.txt');
    expect(message).toContain('nested/untracked.txt');

    for (let i = 0; i < 12; i++) put(path.join(dir, 'zz-' + String(i).padStart(2, '0') + '.txt'), 'x');
    const many = cut();
    expect(many.status).not.toBe(0);
    const bounded = many.stdout + many.stderr;
    expect(bounded).toContain('... and 5 more');
    expect(bounded).not.toContain('zz-11.txt');
    expect(fs.existsSync(out)).toBe(false);
  });
});
