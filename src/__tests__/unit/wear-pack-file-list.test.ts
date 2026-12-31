import { describe, expect, it } from 'vitest';
import { REQUIRED_PACK_PATHS } from '../../../scripts/foundry/assert-packed-dist-cli.mjs';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** Cursor hook files written into the project, including a folder that is not a git checkout. */
const CURSOR_HOOK_FILES = [
  '.cursor/hooks.json',
  '.cursor/hooks/after-file-edit.sh',
  '.cursor/hooks/before-read-file.sh',
  '.cursor/hooks/before-shell-execution.sh',
  '.cursor/hooks/pre-compact.sh',
  '.cursor/hooks/pre-tool-use.sh',
  '.cursor/hooks/xray-cloud-hook.sh',
];

/** Hook snapshot wear writes on top of the 4.0.28 project list. */
const GIT_HOOK_SNAPSHOT = [
  '.xray/state/cursor-hook-wear/hooks.json.written',
  '.xray/state/cursor-hook-wear/meta.json',
];

function listProject(dir: string): string[] {
  const out: string[] = [];
  const walk = (cur: string) => {
    for (const name of readdirSync(cur)) {
      if (name === '.git') continue;
      const abs = path.join(cur, name);
      const rel = path.relative(dir, abs).split(path.sep).join('/');
      if (name === 'node_modules' && cur === dir) {
        const link = path.join(abs, '@0xray', 'repertoire');
        try {
          if (lstatSync(link).isSymbolicLink()) out.push('node_modules/@0xray/repertoire');
        } catch {
          // absent
        }
        continue;
      }
      const st = lstatSync(abs);
      if (st.isSymbolicLink()) {
        const target = readlinkSync(abs);
        const absTarget = path.isAbsolute(target) ? target : path.resolve(path.dirname(abs), target);
        const shown = path.relative(dir, absTarget).split(path.sep).join('/');
        out.push(`${rel} -> ${shown}`);
        continue;
      }
      if (st.isDirectory()) walk(abs);
      else out.push(rel);
    }
  };
  walk(dir);
  return out.filter((rel) => rel !== 'package.json' && rel !== 'package-lock.json').sort();
}

const SKILL_ROOTS = [
  '.opencode/skills/',
  '.grok/plugins/0xray/skills/',
  '.hermes/plugins/xray-hermes/skills/',
  '.openclaw/skills/',
];

/**
 * 4.0.28 copied the role-skill mirror. The mill suit still wears that mirror,
 * so those paths stay out of the project-file diff. Role agent files are not
 * in this filter.
 */
/**
 * 4.0.28 shipped tracked Hermes bytecode and a runtime log file; those were
 * removed in D1-4 hygiene so they stay out of the 4.0.28 missing-file diff.
 */
function isDroppedHermesArtifact(rel: string): boolean {
  const pathOnly = rel.split(" -> ")[0];
  return (
    pathOnly.startsWith(".hermes/plugins/xray-hermes/__pycache__/") ||
    pathOnly === ".hermes/plugins/xray-hermes/logs/framework/routing-outcomes.json"
  );
}

function isDroppedRoleSkill(rel: string): boolean {
  const pathOnly = rel.split(' -> ')[0];
  return SKILL_ROOTS.some((root) => {
    if (!pathOnly.startsWith(root)) return false;
    const rest = pathOnly.slice(root.length);
    return !rest.startsWith('mill/') && !rest.startsWith('inspect/');
  });
}

/** Consumer setup links the package dist and scripts. 4.0.28 did not. That pair is expected. */
/** OpenCode role files the mill suit wears. 4.0.28 did not write these. */
function roleAgentFiles(rels: string[]): string[] {
  return rels.filter((rel) => rel.startsWith('.opencode/agents/') && rel.endsWith('.yml')).sort();
}

function isRootSuitLink(rel: string): boolean {
  const name = rel.startsWith('dist -> ') ? 'dist' : rel.startsWith('scripts -> ') ? 'scripts' : '';
  return name !== '' && rel.includes(`/node_modules/0xray/${name}`);
}

function installAndSetup(dir: string, spec: string, git: boolean, home: string): string[] {
  mkdirSync(dir, { recursive: true });
  mkdirSync(home, { recursive: true });
  writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify({ name: 'acme', version: '1.0.0' })}\n`);
  if (git) execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    FOUNDRY_MACHINE_HOME: home,
    npm_config_cache: path.join(home, '.npm'),
    npm_config_fund: 'false',
    npm_config_audit: 'false',
    npm_config_update_notifier: 'false',
  };
  execFileSync('npm', ['install', spec, '--foreground-scripts', '--no-fund', '--no-audit'], {
    cwd: dir,
    env,
    stdio: 'pipe',
  });
  execFileSync('npx', ['--no-install', '0xray', 'setup'], {
    cwd: dir,
    env,
    stdio: 'pipe',
  });
  if (spec !== '0xray@4.0.28') {
    execFileSync('npx', ['--no-install', '0xray', 'wear'], {
      cwd: dir,
      env,
      stdio: 'pipe',
    });
  }
  return listProject(dir);
}

function assertMcpPathsAfterBareInstall(dir: string, home: string): void {
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    FOUNDRY_MACHINE_HOME: home,
    npm_config_cache: path.join(home, '.npm'),
    npm_config_fund: 'false',
    npm_config_audit: 'false',
    npm_config_update_notifier: 'false',
  };
  execFileSync('npm', ['install', '--ignore-scripts', '--no-fund', '--no-audit'], {
    cwd: dir,
    env,
    stdio: 'pipe',
  });
  const mcp = JSON.parse(readFileSync(path.join(dir, '.mcp.json'), 'utf8')) as {
    mcpServers?: Record<string, { args?: string[] }>;
  };
  const servers = mcp.mcpServers || {};
  for (const spec of Object.values(servers)) {
    for (const arg of spec.args || []) {
      if (!arg.includes('/') && !arg.includes('\\')) continue;
      const abs = path.isAbsolute(arg) ? arg : path.join(dir, arg);
      expect(existsSync(abs), arg).toBe(true);
    }
  }
  const station = readFileSync(path.join(dir, '.xray', 'state', 'STATION.md'), 'utf8');
  expect(station).toMatch(/^Repertoire: on/m);
  const repertoire = servers.repertoire?.args || [];
  const server = repertoire.find((arg) => arg.includes('node_modules/0xray/vendor/'));
  expect(server, repertoire.join(' ')).toBeTruthy();
  expect(existsSync(server || '')).toBe(true);
}

describe('packed tarball file list against 0xray@4.0.28', () => {
  it(
    'matches 4.0.28 outside git except the role-skill mirror, and inside git except that mirror',
    { timeout: 240000, retry: 0 },
    () => {
      const work = mkdtempSync(path.join(tmpdir(), 'xray-pack-gate-'));
      const packDir = path.join(work, 'pack');
      mkdirSync(packDir);
      try {
        execFileSync('npm', ['pack', '--pack-destination', packDir], {
          cwd: repoRoot,
          stdio: 'pipe',
        });
        const tarball = path.join(packDir, readdirSync(packDir).find((name) => name.endsWith('.tgz')) || '');
        expect(tarball.endsWith('.tgz')).toBe(true);

        const oldPlain = installAndSetup(
          path.join(work, 'old-plain'),
          '0xray@4.0.28',
          false,
          path.join(work, 'old-plain-home'),
        );
        const packedPlain = installAndSetup(
          path.join(work, 'new-plain'),
          tarball,
          false,
          path.join(work, 'new-plain-home'),
        );
        const oldGit = installAndSetup(
          path.join(work, 'old-git'),
          '0xray@4.0.28',
          true,
          path.join(work, 'old-git-home'),
        );
        const packedGit = installAndSetup(
          path.join(work, 'new-git'),
          tarball,
          true,
          path.join(work, 'new-git-home'),
        );

        // D1-4 hygiene removed these tracked hermes-agent build/runtime artifacts (Batch 4).
        const retiredArtifacts = [
          '.hermes/plugins/xray-hermes/__pycache__/__init__.cpython-313.pyc',
          '.hermes/plugins/xray-hermes/__pycache__/schemas.cpython-313.pyc',
          '.hermes/plugins/xray-hermes/__pycache__/tools.cpython-313.pyc',
          '.hermes/plugins/xray-hermes/logs/framework/routing-outcomes.json',
        ];
        // #1491 intentionally retired the shipped legacy config in favor of features.json.
        const retiredBy1491 = ['.xray/config.json'];
        const keep = (rel: string) =>
          !isRootSuitLink(rel) &&
          !isDroppedRoleSkill(rel) &&
          !retiredArtifacts.includes(rel) &&
          !retiredBy1491.includes(rel);
        const plainMissing = oldPlain.filter((rel) => !packedPlain.includes(rel) && keep(rel));
        const plainExtra = packedPlain.filter((rel) => !oldPlain.includes(rel) && keep(rel));
        const plainAgents = roleAgentFiles(packedPlain).filter((rel) => !oldPlain.includes(rel));
        expect(plainAgents.length).toBe(0);
        // Mill and inspect agent files were already on 4.0.28. The rest of the role
        // files are the mill suit. Hooks and init.sh stay off unless costume is on.
        // Wear seeds the station ticket and the notes page on every suit.
        const seededPages = ['.xray/state/NOTES.md', '.xray/state/STATION.md'];
        const wornBundle = '.grok/plugins/0xray/bundle.md';
        // The portable marketplace hooks file ships beside the plugin bundle; the manifests do not enable it yet.
        const marketplaceHooks = '.grok/plugins/0xray/marketplace-hooks.json';
        // #1504 installs the Hermes adapter for the shared pre-tool gate.
        const hermesGate = '.hermes/plugins/xray-hermes/pre-tool-gate.mjs';
        expect(plainExtra).toEqual(
          ['.cursor/mcp.json', '.grok/config.toml', wornBundle, marketplaceHooks, hermesGate, ...seededPages, ...GIT_HOOK_SNAPSHOT].sort(),
        );
        expect(plainMissing).toEqual([]);
        for (const rel of retiredBy1491) {
          expect(oldPlain).toContain(rel);
          expect(oldGit).toContain(rel);
          expect(packedPlain).not.toContain(rel);
          expect(packedGit).not.toContain(rel);
        }

        const gitAgents = roleAgentFiles(packedGit).filter((rel) => !oldGit.includes(rel));
        const expectedGit = [
          ...new Set([
            ...oldGit,
            ...CURSOR_HOOK_FILES,
            ...GIT_HOOK_SNAPSHOT,
            '.cursor/mcp.json',
            '.grok/config.toml',
            '.grok/plugins/0xray/bundle.md',
            marketplaceHooks,
            hermesGate,
            ...seededPages,
            ...gitAgents,
          ]),
        ]
          .filter(keep)
          .sort();
        expect(packedGit.filter(keep)).toEqual(expectedGit);
        assertMcpPathsAfterBareInstall(path.join(work, 'new-plain'), path.join(work, 'new-plain-home'));
      } finally {
        rmSync(work, { recursive: true, force: true });
      }
    },
  );
});

describe('goggles organ files are on the pack list', () => {
  it('names the pipeline and the plane map inside the package, not the consumer tree', () => {
    expect(REQUIRED_PACK_PATHS).toContain('dist/integrations/hooks/goggles-pipeline.mjs');
    expect(REQUIRED_PACK_PATHS).toContain('dist/integrations/hooks/goggles-planes.json');
    expect(REQUIRED_PACK_PATHS).toContain('dist/integrations/hooks/goggles-mcp.mjs');
    expect(REQUIRED_PACK_PATHS).toContain('scripts/mjs/run-goggles-mcp.mjs');
    expect(REQUIRED_PACK_PATHS).toContain('scripts/node/suit-seat.cjs');
    expect(existsSync(joinPack('scripts/node/suit-seat.cjs'))).toBe(true);
    expect(existsSync(joinPack('src/integrations/hooks/goggles-pipeline.mjs'))).toBe(true);
    expect(existsSync(joinPack('src/integrations/hooks/goggles-planes.json'))).toBe(true);
    expect(existsSync(joinPack('src/integrations/hooks/goggles-mcp.mjs'))).toBe(true);
    expect(existsSync(joinPack('scripts/mjs/run-goggles-mcp.mjs'))).toBe(true);
  });
});

function joinPack(rel: string): string {
  return path.join(repoRoot, rel);
}
