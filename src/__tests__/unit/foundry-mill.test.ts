import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FOUNDRY_EXO_CANNOT_SHIP, executeReleaseWorkflow } from '../../enforcement/enforcer-tools.js';
import { VersionComplianceProcessor } from '../../processors/implementations/version-compliance-processor.js';
import { eraFromVersion, buildDocsHeader } from '../../../scripts/foundry/version-manager.mjs';
import { bumpBaseline, publishedVersionCheckError } from '../../../scripts/foundry/reconcile-version.mjs';
import { validateReleaseDocs } from '../../../scripts/foundry/validate-release-docs.mjs';
import { mintAfterWear } from '../../cli/commands/foundry-mint-wear.js';
import { millPackageDir, resolveHookInstaller } from '../../../scripts/foundry/mill-root.mjs';
import {
  REQUIRED_PACK_PATHS,
  assertDistCliOnDisk,
  assertPackedPaths,
  parseNpmPackJson,
} from '../../../scripts/foundry/assert-packed-dist-cli.mjs';

const requireCjs = createRequire(import.meta.url);

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function read(rel: string): string {
  return readFileSync(path.join(root, rel), 'utf8');
}

describe('foundry mill — packed dist/cli gate', () => {
  it('rejects a 4.0.13-shaped pack listing with no dist/cli', () => {
    expect(() => assertPackedPaths(['src/cli/index.ts', 'scripts/foundry/mint-suit.cjs'])).toThrow(
      /0xray@4\.0\.13/,
    );
    expect(() => assertPackedPaths(['src/cli/index.ts', 'scripts/foundry/mint-suit.cjs'])).toThrow(
      /dist\/cli\/index\.js/,
    );
  });

  it('accepts a pack listing that includes CLI, orchestrator MCP, Grok hooks, and Cursor hooks', () => {
    expect(REQUIRED_PACK_PATHS).toContain('dist/integrations/cursor/hooks/pre-tool-use.js');
    expect(REQUIRED_PACK_PATHS).toContain('dist/integrations/cursor/hooks/cursor-hook-utils.js');
    expect(REQUIRED_PACK_PATHS).toContain('dist/integrations/cursor/hooks/cursor-usage-receipt.js');
    expect(REQUIRED_PACK_PATHS).toContain('dist/integrations/cursor/hooks/xray-cloud-hook.sh');
    expect(REQUIRED_PACK_PATHS).toContain('dist/integrations/cursor/hooks/pre-tool-use.sh');
    expect(REQUIRED_PACK_PATHS).toContain('dist/integrations/hooks/plates.cjs');
    expect(REQUIRED_PACK_PATHS).toContain('docs-site/docs/plates/memory-recall.md');
    expect(REQUIRED_PACK_PATHS).toContain('docs-site/docs/plates/processor.md');
    expect(REQUIRED_PACK_PATHS).toContain('docs-site/docs/plates/goggles.md');
    expect(REQUIRED_PACK_PATHS).toContain('docs-site/docs/plates/suit.md');
    expect(REQUIRED_PACK_PATHS).toContain('docs-site/docs/plates/kits.md');
    expect(REQUIRED_PACK_PATHS).toContain('docs-site/docs/plates/host-pack.md');
    expect(REQUIRED_PACK_PATHS).toContain('docs-site/docs/plates/glossary.md');
    expect(() => assertPackedPaths(REQUIRED_PACK_PATHS)).not.toThrow();
    expect(() =>
      assertPackedPaths(REQUIRED_PACK_PATHS.map((p) => `package/${p}`)),
    ).not.toThrow();
  });

  it('parses npm pack --json arrays and objects', () => {
    expect(
      parseNpmPackJson(
        JSON.stringify([{ files: REQUIRED_PACK_PATHS.map((path) => ({ path })) }]),
      ),
    ).toEqual(REQUIRED_PACK_PATHS);
    expect(parseNpmPackJson(JSON.stringify({ files: REQUIRED_PACK_PATHS }))).toEqual(
      REQUIRED_PACK_PATHS,
    );
  });

  it('refuses a dist/cli older than src/cli/index.ts', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'xray-stale-dist-'));
    try {
      mkdirSync(path.join(dir, 'dist', 'cli'), { recursive: true });
      mkdirSync(path.join(dir, 'src', 'cli'), { recursive: true });
      const cli = path.join(dir, 'dist', 'cli', 'index.js');
      writeFileSync(cli, 'old\n');
      writeFileSync(path.join(dir, 'src', 'cli', 'index.ts'), 'new\n');
      const past = new Date(Date.now() - 60_000);
      utimesSync(cli, past, past);
      expect(() => assertDistCliOnDisk(dir)).toThrow(/older than src\/cli\/index\.ts/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('prepack and mill publish call the packed dist/cli assert', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string>; files?: string[] };
    expect(pkg.files).toContain('docs-site/docs/plates/');
    expect(pkg.scripts.prepack).toContain('assert-packed-dist-cli.mjs');
    expect(read('scripts/foundry/release.mjs')).toContain('assert-packed-dist-cli.mjs');
    expect(read('scripts/node/consumer-install-smoke.mjs')).toContain(
      'package/dist/cli/index.js',
    );
  });
});

describe('foundry mill — one bumper', () => {
  it('eraFromVersion is major.minor, not patch', () => {
    expect(eraFromVersion('4.0.1')).toBe('4.0');
    expect(buildDocsHeader({}, '4.0.1')).toBe('**4.0** — a suit that survives the context window');
  });

  it('version-manager refuses bump and tag', () => {
    for (const arg of ['patch', 'minor', 'major', '1.2.3', '--tag']) {
      const r = spawnSync(process.execPath, ['scripts/node/version-manager.mjs', arg], {
        cwd: root,
        encoding: 'utf8',
      });
      expect(r.status, arg).not.toBe(0);
      expect(`${r.stdout}${r.stderr}`).toMatch(/@0xray\/foundry release/);
    }
  });

  it('version-manager source does not rewrite markdown counts', () => {
    const src = read('scripts/foundry/version-manager.mjs');
    expect(src).not.toMatch(/\\d\+\\s\+Skills\?/);
    expect(src).not.toContain('applyAgentCountUpdates');
    expect(src).not.toContain('createGitTag');
    expect(src).not.toContain('function bumpVersion');
    expect(src).toContain('--artifacts-only');
  });
});

describe('foundry mill — docs verify, do not rewrite', () => {
  it('validate-release-docs passes on era headers + current CHANGELOG', () => {
    const pkg = JSON.parse(read('package.json')) as { version: string };
    const result = validateReleaseDocs(root);
    expect(result.errors, result.errors.join('\n')).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.version).toBe(pkg.version);
    expect(existsSync(path.join(root, 'llms.txt'))).toBe(true);
  });

  it('Grok marketplace manifest is mill-default and matches package version', () => {
    const pkg = JSON.parse(read('package.json')) as { version: string; files?: string[] };
    const plugin = JSON.parse(read('.grok-plugin/plugin.json')) as {
      name: string;
      version: string;
      description: string;
      author: { name: string; url?: string } | string;
      mcpServers?: string;
      components?: { mcpServers?: unknown };
    };
    expect(pkg.files).toContain('.grok-plugin/');
    expect(plugin.version).toBe(pkg.version);
    expect(plugin.name).toBe('0xray');
    expect(plugin.author).toEqual({
      name: '0xRay AI',
      url: 'https://0xray.ai',
    });
    expect(plugin.mcpServers).toBe('./src/integrations/grok/plugin/0xray/.mcp.json');
    expect(plugin.components).toBeUndefined();
    expect(plugin.description).toMatch(/teams of AI agents/i);
    expect(plugin.description).toMatch(/review changes/i);
    expect(plugin.description).not.toMatch(/45 knowledge skills/i);
  });

  it('llms.txt is the exo agent map: mill+inspect, 7 MCPs, shopPlant, Codex 69, no costume dump', () => {
    const card = read('llms.txt');
    expect(card).toMatch(/mill/);
    expect(card).toMatch(/inspect/);
    expect(card).toMatch(/shop-extract/);
    expect(card).toMatch(/shopPlant/);
    expect(card).toMatch(/69/);
    expect(card).toMatch(/xray-governance/);
    expect(card).toMatch(/xray-orchestrator/);
    expect(card.toLowerCase()).toMatch(/costume/);
    expect(card).not.toMatch(/syncs all 45 skills/i);
    expect(card).not.toContain('`api-design` · `architect-tools`');
    expect(read('README.md')).not.toMatch(/Syncs \*\*45 framework skills\*\*/);
    expect(read('AGENTS.md')).not.toContain('SKILLS.md + 45 skills → platform skill directories');
    expect(read('SKILLS.md')).not.toMatch(/syncs all 45 skills/i);
    expect(read('SKILLS.md')).toMatch(/mill/);
    expect(read('AGENTS-consumer.md')).toMatch(/shopPlant|shop-extract/);
  });

  it('does not require the patch version in features-since-3.1', () => {
    const src = read('scripts/foundry/validate-release-docs.mjs');
    expect(src).not.toContain("rel.includes('features-since-3.1') && !content.includes(version)");
  });

  it('present-tense patch pins stay off kernel and OP-PROC', () => {
    const src = read('scripts/foundry/validate-release-docs.mjs');
    expect(src).toContain('NO_PRESENT_TENSE_PATCH');
    expect(src).toContain('PRESENT_TENSE_PATCH_RE');
    expect(src).toContain('patchRefStripRelPaths()');
    expect(src).toContain('repertoireOptOutErrors');
    const stamper = read('scripts/foundry/version-manager.mjs');
    expect(stamper).toContain('docs-site/docs/architecture/v4-now.md');
    expect(stamper).toContain('docs-site/docs/guides/station-vs-repertoire.md');
    expect(stamper).toContain('grok-bot/ops/LEAD-CADENCE.md');
    expect(stamper).toContain('grok-bot/skills/ship-ready-mill-gate/SKILL.md');
    const stationVs = read('docs-site/docs/guides/station-vs-repertoire.md');
    expect(stationVs).not.toContain('no @0xray/repertoire');
    expect(stationVs).not.toContain('memory_routing stays off');
    expect(stationVs).toMatch(/explicit opt-out only/);
    const heat = read('src/integrations/hooks/station-hook-runtime.cjs');
    expect(heat).not.toContain('memory_routing stays off');
    expect(heat).toContain('Repertoire: module unresolved');
    expect(heat).toContain('matched_primitives: preferLawHits');
    expect(heat).toContain('workingGrowSnapshot');
    expect(heat).not.toContain('Array.isArray(grow.observed) ? grow.observed.length : 0');
    const ingest = read('src/integrations/hooks/station-memory-ingest.mjs');
    expect(ingest).not.toContain('observed: 0');
    expect(ingest).toContain('observed: heatedNames.length');
  });

  it('stamps both features.json files and lock matches package.json', () => {
    const pkg = JSON.parse(read('package.json')) as { version: string };
    const mill = JSON.parse(read('xray/features.json')) as { version: string };
    const worn = JSON.parse(read('.xray/features.json')) as { version: string };
    const lock = JSON.parse(read('package-lock.json')) as {
      version: string;
      packages: Record<string, { version?: string }>;
    };
    const bumper = read('scripts/foundry/version-manager.mjs');
    expect(mill.version).toBe(pkg.version);
    expect(worn.version).toBe(pkg.version);
    expect(lock.version).toBe(pkg.version);
    expect(lock.packages['']?.version).toBe(pkg.version);
    expect(bumper).toContain("updateJsonVersionField('xray/features.json'");
    expect(bumper).toContain("updateJsonVersionField('.xray/features.json'");
    expect(bumper).toContain('updatePackageLockVersion(current)');
    expect(bumper).toContain("'package-lock.json'");
    const reconcile = read('scripts/foundry/reconcile-version.mjs');
    expect(reconcile).toContain('syncPackageLockVersion(rootDir, target)');
    expect(reconcile).toContain('package-lock.json (${lockNow.root} / ${lockNow.pkg}) must match package.json');
    expect(reconcile).toContain('publishedVersionCheckError(local, npm)');
    expect(reconcile).toContain('if (applyMode && bumpType)');
    expect(reconcile).not.toContain('must be > npm');
  });

  it('reconcile --check accepts npm equality and a pre-publish bump, rejects a version behind npm', () => {
    expect(publishedVersionCheckError('4.0.25', '4.0.25')).toBeNull();
    expect(publishedVersionCheckError('4.0.26', '4.0.25')).toBeNull();
    expect(publishedVersionCheckError('4.0.24', '4.0.25')).toBe(
      'package.json (4.0.24) must be >= npm (4.0.25). The bump is npx @0xray/foundry release patch --i-mean-it. That command publishes. A docs fix does not. Stop.',
    );
  });

  it('a companion package bumps from its own npm version, not the exo tag', () => {
    expect(bumpBaseline('0.1.18', '4.2.3', false)).toBe('0.1.18');
    expect(bumpBaseline('4.2.3', '4.2.3', true)).toBe('4.2.3');
    expect(bumpBaseline('4.2.3', null, true)).toBe('4.2.3');
  });

  it('kernel files use era, not a three-part patch stamp on the header line', () => {
    const files = [
      'README.md',
      'AGENTS.md',
      'AGENTS-consumer.md',
      'SKILLS.md',
      'llms.txt',
      'docs-site/docs/index.md',
    ];
    for (const rel of files) {
      const firstKernel = read(rel)
        .split('\n')
        .find((line) => /^\*\*/.test(line) && line.includes('suit that survives'));
      if (firstKernel) {
        expect(firstKernel, rel).not.toMatch(/^\*\*v?\d+\.\d+\.\d+\*\*/);
      }
    }
  });
});

describe('foundry mill — exo cannot ship', () => {
  it('executeReleaseWorkflow is blocked and does not spawn a bumper', async () => {
    const result = await executeReleaseWorkflow(
      'ship it',
      { files: [] },
      'test-job',
      { suggestedAgent: 'enforcer', suggestedSkill: '', confidence: 1, matchedKeyword: 'release-workflow' },
    );
    expect(result.blocked).toBe(true);
    expect(result.passed).toBe(false);
    expect(result.errors).toContain(FOUNDRY_EXO_CANNOT_SHIP);
  });

  it('enforcer-tools no longer execs version-manager bump or npm publish', () => {
    const src = read('src/enforcement/enforcer-tools.ts');
    expect(src).not.toContain('version-manager.mjs ${bumpType}');
    expect(src).not.toContain('git add -A && git commit');
    expect(src).toContain('FOUNDRY_EXO_CANNOT_SHIP');
  });
});

describe('foundry mill — gate and scripts', () => {
  it('full release-gate runs docs validation', () => {
    const src = read('scripts/foundry/release-gate.mjs');
    expect(src).toContain('4/8 Release docs');
    expect(src).toContain('validate-release-docs.mjs');
    expect(src).toContain('assert-packed-dist-cli.mjs');
  });

  it('package.json version scripts do not pass a bump type', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts.version).toContain('scripts/foundry/version-manager.mjs');
    expect(pkg.scripts['version:bump']).toContain('reconcile-version.mjs');
    expect(pkg.scripts['version:sync']).toContain('--artifacts-only');
    expect(pkg.scripts['version:reconcile']).toContain('reconcile-version.mjs');
    expect(pkg.scripts['enforce:versions']).toContain('validate-release-docs.mjs');
    expect(pkg.scripts['release:npm']).toContain('--publish-only');
  });

  it('CI mill workflow is on main and does not run UVM', () => {
    const yml = read('.github/workflows/enforce-version-compliance.yml');
    expect(yml).toContain('branches: [main]');
    expect(yml).not.toContain('master');
    expect(yml).not.toContain('universal-version-manager');
    expect(yml).toContain('release:docs-check');
    expect(yml).toContain('foundry-mill.test.ts');
  });

  it('UVM file is gone', () => {
    expect(existsSync(path.join(root, 'scripts/node/universal-version-manager.js'))).toBe(false);
  });

  it('0xray pack nests scripts/foundry so wear mints without a second mill install', () => {
    const pkg = JSON.parse(read('package.json')) as { files?: string[] };
    expect(pkg.files).toContain('scripts/foundry/');
    expect(read('scripts/node/postinstall.cjs')).toContain('../foundry/mint-suit.cjs');
    expect(read('src/cli/commands/foundry-mint-wear.ts')).toContain('scripts/foundry/mint-suit.cjs');
    const pack = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(pack.status, `${pack.stdout}${pack.stderr}`).toBe(0);
    const parsed: unknown = JSON.parse(pack.stdout);
    const files = (
      Array.isArray(parsed)
        ? (parsed[0] as { files?: Array<{ path?: string } | string> }).files
        : (parsed as { files?: Array<{ path?: string } | string> }).files
    ) ?? [];
    const paths = files.map((f) => (typeof f === 'string' ? f : f.path || ''));
    expect(paths).toContain('scripts/foundry/mint-suit.cjs');
    expect(paths).toContain('scripts/foundry/mill-dna.cjs');
    expect(paths).toContain('scripts/foundry/mill-keccak.cjs');
    expect(paths).toContain('scripts/foundry/mill-plant.cjs');
    expect(paths).toContain('scripts/foundry/hooks.mjs');
    expect(paths).toContain('scripts/foundry/cli.js');
    expect(paths).toContain('scripts/foundry/mill-root.mjs');
    expect(paths).toContain('scripts/foundry/plant/skills/mill/SKILL.md');
    expect(paths).toContain('scripts/foundry/plant/skills/inspect/SKILL.md');
    const leftoverPacked = [
      'scripts/foundry/plant/skills/sound/SKILL.md',
      'scripts/foundry/plant/skills/sound-inspect/SKILL.md',
      'scripts/foundry/plant/skills/sound-mixer/SKILL.md',
      'scripts/foundry/plant/skills/blip/SKILL.md',
      'scripts/foundry/plant/skills/blip-inspect/SKILL.md',
      'scripts/foundry/plant/skills/blip-vibe/SKILL.md',
      'scripts/foundry/plant/skills/blip-looker/SKILL.md',
      'scripts/foundry/plant/motions/registry.json',
      'scripts/foundry/sound-rippel.cjs',
      'scripts/foundry/sound-mixer.cjs',
      'scripts/foundry/blip-vibe.cjs',
      'scripts/foundry/blip-looker.cjs',
      'scripts/foundry/blip-scene.cjs',
      'scripts/foundry/sound-taste.cjs',
      'scripts/foundry/sound-voice.cjs',
    ];
    for (const rel of leftoverPacked) {
      if (existsSync(path.join(root, rel))) expect(paths).toContain(rel);
    }
    expect(paths).toContain('llms.txt');
    expect(paths).toContain('scripts/node/pack-tmp-suit-proof.mjs');
    expect(paths).toContain('.grok-plugin/plugin.json');
  });

  it('mill is extracted as publishable @0xray/foundry', () => {
    const mill = JSON.parse(read('scripts/foundry/package.json')) as {
      name: string;
      private?: boolean;
      version: string;
      bin?: string | Record<string, string>;
    };
    expect(mill.name).toBe('@0xray/foundry');
    expect(mill.private).not.toBe(true);
    expect(mill.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(read('scripts/foundry/CHANGELOG.md')).toContain(`## [${mill.version}]`);
    expect(read('scripts/foundry/plant/agents/mill.yml')).toContain(`version: "${mill.version}"`);
    expect(read('scripts/foundry/plant/agents/inspect.yml')).toContain(`version: "${mill.version}"`);
    expect(read('llms.txt')).toContain(`@0xray/foundry\` ${mill.version}`);
    expect(mill.bin).toEqual({ '0xray-foundry': 'cli.js' });
    expect(read('scripts/foundry/release.mjs')).toContain('--i-mean-it');
    expect(read('scripts/foundry/cli.mjs')).toContain('FOUNDRY_RELEASE');
    expect(read('scripts/foundry/cli.mjs')).toContain('ci-monitor.mjs');
    expect(read('scripts/foundry/cli.mjs')).toContain('hooks.mjs');
    expect(existsSync(path.join(root, 'scripts/foundry/cli.js'))).toBe(true);
    expect(existsSync(path.join(root, 'scripts/foundry/cli.mjs'))).toBe(true);
    expect(existsSync(path.join(root, 'scripts/foundry/README.md'))).toBe(true);
    expect(existsSync(path.join(root, 'scripts/foundry/CHANGELOG.md'))).toBe(true);
    expect(existsSync(path.join(root, 'scripts/foundry/release.mjs'))).toBe(true);
    expect(read('scripts/foundry/release.mjs')).toContain('--publish-only');
    expect(existsSync(path.join(root, 'scripts/foundry/plant/skills/mill/SKILL.md'))).toBe(true);
    expect(existsSync(path.join(root, 'scripts/foundry/plant/skills/inspect/SKILL.md'))).toBe(true);
    expect(existsSync(path.join(root, 'scripts/foundry/plant/agents/mill.yml'))).toBe(true);
    expect(existsSync(path.join(root, 'scripts/foundry/plant/agents/inspect.yml'))).toBe(true);
    expect(existsSync(path.join(root, 'scripts/foundry/mill-plant.cjs'))).toBe(true);
    const leftoverOrgans = [
      'scripts/foundry/plant/skills/sound/SKILL.md',
      'scripts/foundry/plant/skills/sound-inspect/SKILL.md',
      'scripts/foundry/plant/skills/sound-mixer/SKILL.md',
      'scripts/foundry/plant/skills/blip/SKILL.md',
      'scripts/foundry/plant/skills/blip-inspect/SKILL.md',
      'scripts/foundry/plant/skills/blip-vibe/SKILL.md',
      'scripts/foundry/plant/skills/blip-looker/SKILL.md',
      'scripts/foundry/plant/motions/registry.json',
      'scripts/foundry/plant/agents/sound.yml',
      'scripts/foundry/plant/agents/sound-inspect.yml',
      'scripts/foundry/plant/agents/sound-mixer.yml',
      'scripts/foundry/plant/agents/blip.yml',
      'scripts/foundry/plant/agents/blip-inspect.yml',
      'scripts/foundry/plant/agents/blip-vibe.yml',
      'scripts/foundry/plant/agents/blip-looker.yml',
    ].filter((rel) => existsSync(path.join(root, rel)));
    const millPlantCopy = [
      'scripts/foundry/plant/skills/inspect/SKILL.md',
      'scripts/foundry/plant/skills/mill/SKILL.md',
      'scripts/foundry/plant/agents/mill.yml',
      'scripts/foundry/plant/agents/inspect.yml',
      'scripts/foundry/README.md',
      'scripts/foundry/mint-suit.cjs',
      'scripts/foundry/mill-plant.cjs',
      'scripts/foundry/inspect.mjs',
      'scripts/foundry/cli.mjs',
      ...leftoverOrgans,
    ]
      .map((rel) => read(rel))
      .join('\n');
    expect(millPlantCopy).not.toMatch(/\bhangar\b/i);
    expect(millPlantCopy).not.toMatch(/\bhanger\b/i);
    expect(millPlantCopy).not.toMatch(/\bgarment\b/i);
    expect(read('scripts/foundry/plant/agents/mill.yml')).not.toContain('mill-fill mill plant');
    expect(read('scripts/foundry/plant/skills/inspect/SKILL.md')).toContain('**Isolated HOME.**');
    expect(read('scripts/foundry/cli.mjs')).toContain('inspect: { script: "inspect.mjs"');
    expect(read('scripts/foundry/inspect.mjs')).toContain('npmTarballUrl');
    expect(read('scripts/foundry/inspect.mjs')).toContain('resolveGrokPluginDests');
    expect(read('scripts/foundry/inspect.mjs')).not.toMatch(
      /const dest = home \? path\.join\(home,\s*"\.grok"/,
    );
  });

  it('mill plant fastens mill+inspect and does not wear the catalog', () => {
    const { mintConsumerSuit, wantsCostume } = requireCjs(
      path.join(root, 'scripts/foundry/mint-suit.cjs'),
    ) as {
      mintConsumerSuit: (
        pkg: string,
        target: string,
        log: (...a: unknown[]) => void,
      ) => {
        suit: string;
        millPlant?: { skills: string[] };
        costume?: boolean;
      };
      wantsCostume: (dir: string) => boolean;
    };
    expect(wantsCostume(root)).toBe(true);
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-empty-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '1.0.0' }, null, 2)}\n`,
      );
      expect(wantsCostume(tmp)).toBe(false);
      const inventory = mintConsumerSuit(root, tmp, () => undefined);
      expect(inventory.costume).toBe(false);
      expect(inventory.suit).toBe('fastened');
      expect(inventory.millPlant?.skills).toEqual(expect.arrayContaining(['mill', 'inspect']));
      expect(readFileSync(path.join(tmp, '.opencode/skills/inspect/SKILL.md'), 'utf8')).toContain(
        'Inspect AI work',
      );
      expect(existsSync(path.join(tmp, '.opencode/agents/mill.yml'))).toBe(true);
      expect(existsSync(path.join(tmp, '.opencode/agents/inspect.yml'))).toBe(true);
      expect(existsSync(path.join(tmp, '.opencode/skills/enforcer/SKILL.md'))).toBe(false);
      expect(existsSync(path.join(tmp, '.opencode/skills/ui-ux-design/SKILL.md'))).toBe(false);
      expect(existsSync(path.join(tmp, '.opencode/agents/boot-orchestrator.yml'))).toBe(false);
      expect(existsSync(path.join(tmp, '.grok/plugins/0xray/skills/inspect/SKILL.md'))).toBe(true);
      expect(existsSync(path.join(tmp, '.hermes/plugins/xray-hermes/skills/mill/SKILL.md'))).toBe(
        true,
      );
      expect(existsSync(path.join(tmp, '.openclaw/skills/inspect/SKILL.md'))).toBe(true);
      expect(existsSync(path.join(tmp, '.opencode/agents/enforcer.yml'))).toBe(false);
      mkdirSync(path.join(tmp, 'src/skills/acme-tool'), { recursive: true });
      writeFileSync(path.join(tmp, 'src/skills/acme-tool/SKILL.md'), 'CONSUMER ACME\n');
      const overlay = mintConsumerSuit(root, tmp, () => undefined);
      expect(overlay.suit).toBe('overlay');
      expect(readFileSync(path.join(tmp, '.opencode/skills/acme-tool/SKILL.md'), 'utf8')).toBe(
        'CONSUMER ACME\n',
      );
      expect(existsSync(path.join(tmp, '.opencode/skills/mill/SKILL.md'))).toBe(true);
      expect(existsSync(path.join(tmp, '.opencode/skills/inspect/SKILL.md'))).toBe(true);
      writeFileSync(path.join(tmp, 'foundry.json'), `${JSON.stringify({ costume: true }, null, 2)}\n`);
      expect(wantsCostume(tmp)).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('consumer wear copies catalog skills and role files when costume is off', () => {
    const { mintConsumerSuit } = requireCjs(path.join(root, 'scripts/foundry/mint-suit.cjs')) as {
      mintConsumerSuit: (pkg: string, target: string, log: (...a: unknown[]) => void) => void;
    };
    const mill = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-costume-mill-'));
    const consumer = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-costume-app-'));
    try {
      writeFileSync(
        path.join(mill, 'package.json'),
        `${JSON.stringify({ name: '0xray', version: '4.0.2' }, null, 2)}\n`,
      );
      mkdirSync(path.join(mill, 'src/skills/enforcer'), { recursive: true });
      mkdirSync(path.join(mill, 'scripts/foundry/plant/skills/mill'), { recursive: true });
      mkdirSync(path.join(mill, 'scripts/foundry/plant/agents'), { recursive: true });
      writeFileSync(path.join(mill, 'src/skills/enforcer/SKILL.md'), 'COSTUME ENFORCER\n');
      writeFileSync(path.join(mill, 'scripts/foundry/plant/skills/mill/SKILL.md'), 'MILL PLANT\n');
      writeFileSync(path.join(mill, 'scripts/foundry/plant/agents/mill.yml'), 'name: mill\n');
      mkdirSync(path.join(mill, '.opencode/agents'), { recursive: true });
      writeFileSync(path.join(mill, '.opencode/agents/orchestrator.yml'), 'name: costume-orch\n');
      writeFileSync(
        path.join(consumer, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '1.0.0' }, null, 2)}\n`,
      );
      mintConsumerSuit(mill, consumer, () => undefined);
      expect(existsSync(path.join(consumer, '.opencode/skills/enforcer/SKILL.md'))).toBe(false);
      expect(existsSync(path.join(consumer, '.opencode/agents/orchestrator.yml'))).toBe(false);
      expect(readFileSync(path.join(consumer, '.opencode/skills/mill/SKILL.md'), 'utf8')).toBe(
        'MILL PLANT\n',
      );
      const inv = JSON.parse(
        readFileSync(path.join(consumer, '.xray/foundry-inventory.json'), 'utf8'),
      ) as { suit: string };
      expect(inv.suit).toBe('fastened');
    } finally {
      rmSync(mill, { recursive: true, force: true });
      rmSync(consumer, { recursive: true, force: true });
    }
  });

  it('dead wrappers are gone', () => {
    expect(existsSync(path.join(root, 'scripts/node/sync-versions.mjs'))).toBe(false);
    expect(existsSync(path.join(root, 'scripts/node/release.js'))).toBe(false);
  });

  it('mill root is FOUNDRY_ROOT or cwd, not __dirname/../..', () => {
    const src = read('scripts/foundry/mill-root.mjs');
    expect(src).toContain('FOUNDRY_ROOT');
    expect(src).toContain('process.cwd()');
    for (const rel of [
      'version-manager.mjs',
      'validate-release-docs.mjs',
      'reconcile-version.mjs',
      'release.mjs',
      'release-gate.mjs',
      'assert-packed-dist-cli.mjs',
    ]) {
      const mill = read(`scripts/foundry/${rel}`);
      expect(mill, rel).not.toMatch(/path\.resolve\(__dirname,\s*['"]\.\.\/\.\.['"]\)/);
    }
  });

  it('VersionComplianceProcessor uses package.json SSOT, not UVM 1-ahead', async () => {
    const proc = new VersionComplianceProcessor(root);
    const result = await proc.validateVersionCompliance();
    expect(result.uvmVersion).toBe('FROZEN');
    expect(result.compliant).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.fixes?.some((f) => f.command.includes('universal-version-manager'))).toBeFalsy();
  });
});

describe('foundry mill — mint from consumer SSOT', () => {
  it('writes inventory and fills AGENTS placeholders from their package.json', () => {
    const { mintConsumerFromSsot, deployManagedAgents } = requireCjs(
      path.join(root, 'scripts/node/postinstall.cjs'),
    ) as {
      mintConsumerFromSsot: (pkg: string, target: string, log: (...a: unknown[]) => void) => {
        consumer: { name: string; version: string };
        suit: string;
        dna?: string;
      };
      deployManagedAgents: (pkg: string, target: string, log: (...a: unknown[]) => void) => void;
    };
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-mint-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '2.3.4' }, null, 2)}\n`,
      );
      const noop = () => undefined;
      const inventory = mintConsumerFromSsot(root, tmp, noop);
      expect(inventory.consumer.name).toBe('acme-app');
      expect(inventory.suit).toBe('fastened');
      expect(inventory).toHaveProperty('dna');
      const receipt = JSON.parse(readFileSync(path.join(tmp, '.xray/foundry-inventory.json'), 'utf8')) as {
        consumer: { name: string; version: string };
        dna: string;
        mintedAt: string;
      };
      expect(receipt.consumer).toEqual({ name: 'acme-app', version: '2.3.4' });
      expect(receipt.dna).toMatch(/^0x[0-9a-f]{64}$/);
      const { inventoryDna } = requireCjs(path.join(root, 'scripts/foundry/mill-dna.cjs')) as {
        inventoryDna: (inv: Record<string, unknown>) => string;
      };
      expect(inventoryDna({ ...receipt, mintedAt: '2099-01-01T00:00:00.000Z' })).toBe(receipt.dna);
      expect(
        inventoryDna({ consumer: { name: 'acme', version: '1.0.0' }, suit: 'overlay' }),
      ).toBe('0x8e4801128164478c23726a44b13e6b5bebb9187050ad484495a0ea4718b44424');
      mkdirSync(path.join(tmp, '.xray'), { recursive: true });
      deployManagedAgents(root, tmp, noop);
      const agents = readFileSync(path.join(tmp, 'AGENTS.md'), 'utf8');
      expect(agents).toContain('**acme-app**');
      expect(agents).toContain('(2.3.4)');
      expect(agents).not.toContain('{{CONSUMER_NAME}}');
      expect(agents.startsWith('<!-- 0xray-managed:begin -->')).toBe(true);
      expect(agents).toContain('<!-- 0xray-managed:end -->');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('leaves a hand-edited AGENTS.md and writes AGENTS.md.0xray-new', () => {
    const { deployManagedAgents } = requireCjs(path.join(root, 'scripts/node/postinstall.cjs')) as {
      deployManagedAgents: (pkg: string, target: string, log: (...a: unknown[]) => void) => void;
    };
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-agents-guard-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '2.3.4' }, null, 2)}\n`,
      );
      deployManagedAgents(root, tmp, () => undefined);
      const agentsPath = path.join(tmp, 'AGENTS.md');
      const managed = readFileSync(agentsPath, 'utf8');
      const outside = `${managed.trimEnd()}\n\n## Local notes\nDo not clobber.\n`;
      writeFileSync(agentsPath, outside);
      const legacy = mkdtempSync(path.join(os.tmpdir(), 'xray-agents-legacy-'));
      writeFileSync(path.join(legacy, 'package.json'), `${JSON.stringify({ name: 'acme-app', version: '1.0.0' })}\n`);
      writeFileSync(path.join(legacy, 'AGENTS.md'), '# Hand edited\n\n<!-- 0xray-managed -->\n');
      try {
        deployManagedAgents(root, tmp, () => undefined);
        expect(readFileSync(agentsPath, 'utf8')).toBe(outside);
        const sidecar = readFileSync(path.join(tmp, 'AGENTS.md.0xray-new'), 'utf8');
        expect(sidecar).toContain('<!-- 0xray-managed:begin -->');
        expect(sidecar).toContain('**acme-app**');
        expect(sidecar).not.toContain('## Local notes');

        const legacyBefore = readFileSync(path.join(legacy, 'AGENTS.md'), 'utf8');
        deployManagedAgents(root, legacy, () => undefined);
        expect(readFileSync(path.join(legacy, 'AGENTS.md'), 'utf8')).toBe(legacyBefore);
        expect(readFileSync(path.join(legacy, 'AGENTS.md.0xray-new'), 'utf8')).toContain('<!-- 0xray-managed:end -->');
      } finally {
        rmSync(legacy, { recursive: true, force: true });
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('runPostinstall writes nothing; mint still overlays the suit', () => {
    const src = read('scripts/node/postinstall.cjs');
    expect(src).not.toContain('installAllBridges');
    expect(src).not.toContain('setup');
    const start = src.indexOf('function runPostinstall');
    const end = src.indexOf('module.exports');
    const body = src.slice(start, end);
    expect(body).toContain('npx 0xray wear');
    expect(body).not.toContain('installAllBridges');
    expect(body).not.toContain('mintConsumerSuit');

    const { mintConsumerSuit } = requireCjs(path.join(root, 'scripts/foundry/mint-suit.cjs')) as {
      mintConsumerSuit: (pkg: string, target: string, log: (...a: unknown[]) => void) => void;
    };
    const mill = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-millpkg-'));
    const consumer = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-consumer-'));
    try {
      writeFileSync(
        path.join(mill, 'package.json'),
        `${JSON.stringify({ name: '0xray', version: '4.0.1' }, null, 2)}\n`,
      );
      writeFileSync(
        path.join(mill, 'AGENTS-consumer.md'),
        `# Agents\n\n**{{CONSUMER_NAME}}**{{CONSUMER_VERSION_PAREN}}\n\n<!-- 0xray-managed -->\n`,
      );
      mkdirSync(path.join(mill, 'xray'), { recursive: true });
      writeFileSync(
        path.join(mill, 'xray/codex.json'),
        `${JSON.stringify({ terms: { '1': { title: 'mill' } } }, null, 2)}\n`,
      );
      writeFileSync(
        path.join(mill, 'xray/features.json'),
        `${JSON.stringify({ version: '4.0.1' }, null, 2)}\n`,
      );
      writeFileSync(
        path.join(consumer, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '2.3.4' }, null, 2)}\n`,
      );
      mkdirSync(path.join(consumer, 'src/skills/acme-tool'), { recursive: true });
      writeFileSync(path.join(consumer, 'src/skills/acme-tool/SKILL.md'), 'CONSUMER ACME\n');
      mkdirSync(path.join(consumer, 'xray'), { recursive: true });
      writeFileSync(path.join(consumer, 'xray/AGENTS.md'), '# Acme card\n');
      mintConsumerSuit(mill, consumer, () => undefined);
      expect(readFileSync(path.join(consumer, 'AGENTS.md'), 'utf8')).toContain('Acme card');
      expect(readFileSync(path.join(consumer, '.opencode/skills/acme-tool/SKILL.md'), 'utf8')).toBe(
        'CONSUMER ACME\n',
      );
      const receipt = JSON.parse(
        readFileSync(path.join(consumer, '.xray/foundry-inventory.json'), 'utf8'),
      ) as { suit: string; facets: { agentsCard: boolean } };
      expect(receipt.suit).toBe('overlay');
      expect(receipt.facets.agentsCard).toBe(true);
    } finally {
      rmSync(mill, { recursive: true, force: true });
      rmSync(consumer, { recursive: true, force: true });
    }
  });

  it('overlays skills, agents, and constitution onto the project', () => {
    const { mintConsumerSuit } = requireCjs(path.join(root, 'scripts/foundry/mint-suit.cjs')) as {
      mintConsumerSuit: (
        pkg: string,
        target: string,
        log: (...a: unknown[]) => void,
      ) => {
        suit: string;
        facets: { constitution: boolean; skills: string[]; agents: string[] };
      };
    };
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-overlay-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '2.3.4' }, null, 2)}\n`,
      );
      mkdirSync(path.join(tmp, 'src/skills/acme-tool'), { recursive: true });
      mkdirSync(path.join(tmp, 'src/skills/enforcer'), { recursive: true });
      mkdirSync(path.join(tmp, 'src/skills/nope'), { recursive: true });
      mkdirSync(path.join(tmp, 'src/opencode/agents'), { recursive: true });
      mkdirSync(path.join(tmp, '.opencode/skills/enforcer'), { recursive: true });
      mkdirSync(path.join(tmp, '.opencode/agents'), { recursive: true });
      mkdirSync(path.join(tmp, '.xray'), { recursive: true });
      mkdirSync(path.join(tmp, 'xray'), { recursive: true });
      writeFileSync(path.join(tmp, '.opencode/skills/enforcer/SKILL.md'), 'MILL GARMENT\n');
      writeFileSync(path.join(tmp, 'src/skills/acme-tool/SKILL.md'), 'CONSUMER ACME\n');
      writeFileSync(path.join(tmp, 'src/skills/enforcer/SKILL.md'), 'CONSUMER ENFORCER\n');
      writeFileSync(path.join(tmp, 'src/skills/nope/index.ts'), 'export {}\n');
      writeFileSync(path.join(tmp, 'src/opencode/agents/acme.yml'), 'name: acme\n');
      writeFileSync(
        path.join(tmp, '.xray/codex.json'),
        `${JSON.stringify({ terms: { '1': { title: 'mill-term' }, '11': { title: 'keep' } } }, null, 2)}\n`,
      );
      writeFileSync(
        path.join(tmp, 'xray/codex.json'),
        `${JSON.stringify({ terms: { '1': { title: 'acme-constitution' } } }, null, 2)}\n`,
      );
      writeFileSync(
        path.join(tmp, 'xray/features.json'),
        `${JSON.stringify({ suit_temperament: { profile: 'strict' } }, null, 2)}\n`,
      );
      writeFileSync(
        path.join(tmp, '.xray/features.json'),
        `${JSON.stringify({ suit_temperament: { profile: 'guided' }, token_optimization: { enabled: true } }, null, 2)}\n`,
      );

      const inventory = mintConsumerSuit(root, tmp, () => undefined);
      expect(inventory.suit).toBe('overlay');
      expect(inventory.facets.constitution).toBe(true);
      expect(inventory.facets.skills).toEqual(expect.arrayContaining(['acme-tool', 'enforcer']));
      expect(inventory.facets.skills).not.toContain('nope');
      expect(readFileSync(path.join(tmp, '.opencode/skills/enforcer/SKILL.md'), 'utf8')).toBe(
        'CONSUMER ENFORCER\n',
      );
      expect(readFileSync(path.join(tmp, '.opencode/agents/acme.yml'), 'utf8')).toBe('name: acme\n');
      expect(existsSync(path.join(tmp, '.opencode/agents/orchestrator.yml'))).toBe(false);
      const codex = JSON.parse(readFileSync(path.join(tmp, '.xray/codex.json'), 'utf8')) as {
        terms: Record<string, { title: string }>;
      };
      expect(codex.terms['1'].title).toBe('acme-constitution');
      expect(codex.terms['11'].title).toBe('keep');
      const features = JSON.parse(readFileSync(path.join(tmp, '.xray/features.json'), 'utf8')) as {
        suit_temperament: { profile: string };
        token_optimization: { enabled: boolean };
      };
      expect(features.suit_temperament.profile).toBe('strict');
      expect(features.token_optimization.enabled).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('overlays skills onto worn Grok plugin dirs; file remap does not throw', () => {
    const { mintConsumerSuit } = requireCjs(path.join(root, 'scripts/foundry/mint-suit.cjs')) as {
      mintConsumerSuit: (pkg: string, target: string, log: (...a: unknown[]) => void) => {
        suit: string;
        skipped?: boolean;
      };
    };
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-floors-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '1.0.0' }, null, 2)}\n`,
      );
      mkdirSync(path.join(tmp, 'src/skills/acme-tool'), { recursive: true });
      mkdirSync(path.join(tmp, '.grok/plugins/0xray/skills'), { recursive: true });
      writeFileSync(path.join(tmp, 'src/skills/acme-tool/SKILL.md'), 'CONSUMER ACME\n');
      const inventory = mintConsumerSuit(root, tmp, () => undefined);
      expect(inventory.suit).toBe('overlay');
      expect(readFileSync(path.join(tmp, '.opencode/skills/acme-tool/SKILL.md'), 'utf8')).toBe(
        'CONSUMER ACME\n',
      );
      expect(
        readFileSync(path.join(tmp, '.grok/plugins/0xray/skills/acme-tool/SKILL.md'), 'utf8'),
      ).toBe('CONSUMER ACME\n');

      writeFileSync(
        path.join(tmp, 'foundry.json'),
        `${JSON.stringify({ skills: 'xray/codex.json' }, null, 2)}\n`,
      );
      mkdirSync(path.join(tmp, 'xray'), { recursive: true });
      writeFileSync(path.join(tmp, 'xray/codex.json'), '{ not-a-dir }\n');
      expect(() => mintConsumerSuit(root, tmp, () => undefined)).not.toThrow();
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('JSON mill-fill keeps mill keys; invalid plant JSON leaves the worn files', () => {
    const { mintConsumerSuit } = requireCjs(path.join(root, 'scripts/foundry/mint-suit.cjs')) as {
      mintConsumerSuit: (pkg: string, target: string, log: (...a: unknown[]) => void) => unknown;
    };
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-modes-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '1.0.0' }, null, 2)}\n`,
      );
      mkdirSync(path.join(tmp, 'xray'), { recursive: true });
      mkdirSync(path.join(tmp, '.xray'), { recursive: true });
      writeFileSync(
        path.join(tmp, '.xray/features.json'),
        `${JSON.stringify({ suit_temperament: { profile: 'guided' }, token_optimization: { enabled: true } }, null, 2)}\n`,
      );
      writeFileSync(
        path.join(tmp, 'xray/features.json'),
        `${JSON.stringify({ suit_temperament: { profile: 'strict' } }, null, 2)}\n`,
      );
      mintConsumerSuit(root, tmp, () => undefined);
      const features = JSON.parse(readFileSync(path.join(tmp, '.xray/features.json'), 'utf8')) as {
        token_optimization?: { enabled: boolean };
        suit_temperament: { profile: string };
      };
      expect(features.suit_temperament.profile).toBe('strict');
      expect(features.token_optimization?.enabled).toBe(true);

      writeFileSync(path.join(tmp, '.xray/codex.json'), `${JSON.stringify({ terms: { '1': { title: 'keep' } } }, null, 2)}\n`);
      writeFileSync(path.join(tmp, 'xray/codex.json'), 'not-json');
      mintConsumerSuit(root, tmp, () => undefined);
      const codex = JSON.parse(readFileSync(path.join(tmp, '.xray/codex.json'), 'utf8')) as {
        terms: Record<string, { title: string }>;
      };
      expect(codex.terms['1'].title).toBe('keep');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('skips skills overlay when plant path is the worn skills dir', () => {
    const { mintConsumerSuit } = requireCjs(path.join(root, 'scripts/foundry/mint-suit.cjs')) as {
      mintConsumerSuit: (pkg: string, target: string, log: (...a: unknown[]) => void) => unknown;
    };
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-same-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '1.0.0' }, null, 2)}\n`,
      );
      mkdirSync(path.join(tmp, '.opencode/skills/enforcer'), { recursive: true });
      writeFileSync(path.join(tmp, '.opencode/skills/enforcer/SKILL.md'), 'MILL GARMENT\n');
      writeFileSync(
        path.join(tmp, 'foundry.json'),
        `${JSON.stringify({ skills: '.opencode/skills' }, null, 2)}\n`,
      );
      mintConsumerSuit(root, tmp, () => undefined);
      expect(readFileSync(path.join(tmp, '.opencode/skills/enforcer/SKILL.md'), 'utf8')).toBe(
        'MILL GARMENT\n',
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('mintAfterWear overlays plant skills onto the project', () => {
    expect(read('src/cli/commands/foundry-mint-wear.ts')).toContain('fileURLToPath');
    expect(read('src/cli/commands/opencode-install.ts')).toContain('mintAfterWear');
    expect(read('src/cli/commands/skill-install.ts')).not.toContain('mintAfterWear');
    expect(read('src/cli/commands/hermes-install.ts')).toContain('mintAfterWear');
    expect(read('src/cli/commands/openclaw-install.ts')).toContain('mintAfterWear');
    expect(read('src/integrations/grok/grok-cli.ts')).toContain('mintAfterWear');
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-wear-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '1.0.0' }, null, 2)}\n`,
      );
      mkdirSync(path.join(tmp, 'src/skills/acme-tool'), { recursive: true });
      mkdirSync(path.join(tmp, '.opencode/skills/enforcer'), { recursive: true });
      writeFileSync(path.join(tmp, 'src/skills/acme-tool/SKILL.md'), 'CONSUMER ACME\n');
      writeFileSync(path.join(tmp, '.opencode/skills/enforcer/SKILL.md'), 'MILL GARMENT\n');
      mintAfterWear(tmp);
      expect(readFileSync(path.join(tmp, '.opencode/skills/acme-tool/SKILL.md'), 'utf8')).toBe(
        'CONSUMER ACME\n',
      );
      expect(readFileSync(path.join(tmp, '.opencode/skills/enforcer/SKILL.md'), 'utf8')).toBe(
        'MILL GARMENT\n',
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('project skill dirs stay in the milled tree', () => {
    const { listProjectSkillDirs } = requireCjs(path.join(root, 'scripts/foundry/mint-suit.cjs')) as {
      listProjectSkillDirs: (dir: string) => string[];
    };
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-skill-dirs-'));
    try {
      const dests = listProjectSkillDirs(tmp);
      expect(dests.every((d) => d.startsWith(tmp))).toBe(true);
      expect(dests).toEqual([
        path.join(tmp, '.opencode', 'skills'),
        path.join(tmp, '.grok', 'plugins', '0xray', 'skills'),
        path.join(tmp, '.hermes', 'plugins', 'xray-hermes', 'skills'),
        path.join(tmp, '.openclaw', 'skills'),
      ]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('config mill-fill keeps mill keys; invalid plant JSON leaves the worn files', () => {
    const { mintConsumerSuit } = requireCjs(path.join(root, 'scripts/foundry/mint-suit.cjs')) as {
      mintConsumerSuit: (pkg: string, target: string, log: (...a: unknown[]) => void) => unknown;
    };
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-config-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '1.0.0' }, null, 2)}\n`,
      );
      mkdirSync(path.join(tmp, 'xray'), { recursive: true });
      mkdirSync(path.join(tmp, '.xray'), { recursive: true });
      writeFileSync(
        path.join(tmp, '.xray/config.json'),
        `${JSON.stringify({ mill: true, keep: true }, null, 2)}\n`,
      );
      writeFileSync(
        path.join(tmp, 'xray/config.json'),
        `${JSON.stringify({ mill: false }, null, 2)}\n`,
      );
      mintConsumerSuit(root, tmp, () => undefined);
      const config = JSON.parse(readFileSync(path.join(tmp, '.xray/config.json'), 'utf8')) as {
        mill: boolean;
        keep?: boolean;
      };
      expect(config.mill).toBe(false);
      expect(config.keep).toBe(true);
      writeFileSync(path.join(tmp, 'xray/config.json'), 'not-json');
      mintConsumerSuit(root, tmp, () => undefined);
      expect(JSON.parse(readFileSync(path.join(tmp, '.xray/config.json'), 'utf8')).keep).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('foundry.json remaps mill SSOT paths and rejects traversal', () => {
    const { mintConsumerSuit, resolveInside } = requireCjs(
      path.join(root, 'scripts/foundry/mint-suit.cjs'),
    ) as {
      mintConsumerSuit: (pkg: string, target: string, log: (...a: unknown[]) => void) => {
        suit: string;
        params: { codex: string };
      };
      resolveInside: (dir: string, rel: string) => string | null;
    };
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-params-'));
    try {
      expect(resolveInside(tmp, '../etc/passwd')).toBeNull();
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '1.0.0' }, null, 2)}\n`,
      );
      mkdirSync(path.join(tmp, 'suit'), { recursive: true });
      mkdirSync(path.join(tmp, '.xray'), { recursive: true });
      writeFileSync(
        path.join(tmp, 'foundry.json'),
        `${JSON.stringify({ codex: 'suit/codex.json' }, null, 2)}\n`,
      );
      writeFileSync(
        path.join(tmp, 'suit/codex.json'),
        `${JSON.stringify({ terms: { '99': { title: 'only-theirs' } } }, null, 2)}\n`,
      );
      writeFileSync(
        path.join(tmp, '.xray/codex.json'),
        `${JSON.stringify({ terms: { '1': { title: 'mill' } } }, null, 2)}\n`,
      );
      const inventory = mintConsumerSuit(root, tmp, () => undefined);
      expect(inventory.params.codex).toBe('suit/codex.json');
      const codex = JSON.parse(readFileSync(path.join(tmp, '.xray/codex.json'), 'utf8')) as {
        terms: Record<string, unknown>;
      };
      expect(codex.terms['99']).toBeTruthy();
      expect(codex.terms['1']).toBeTruthy();
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('does not write inventory on dogfood', () => {
    const { mintConsumerFromSsot } = requireCjs(path.join(root, 'scripts/foundry/mint-suit.cjs')) as {
      mintConsumerFromSsot: (
        pkg: string,
        target: string,
        log: (...a: unknown[]) => void,
      ) => { skipped?: boolean; suit: string };
    };
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-dogfood-'));
    try {
      writeFileSync(path.join(tmp, 'package.json'), `${JSON.stringify({ name: 'acme-app' }, null, 2)}\n`);
      const result = mintConsumerFromSsot(tmp, tmp, () => undefined);
      expect(result.skipped).toBe(true);
      expect(result.suit).toBe('dogfood');
      expect(existsSync(path.join(tmp, '.xray/foundry-inventory.json'))).toBe(false);
      const { mintConsumerSuit } = requireCjs(path.join(root, 'scripts/foundry/mint-suit.cjs')) as {
        mintConsumerSuit: (pkg: string, target: string, log: (...a: unknown[]) => void) => {
          skipped?: boolean;
        };
      };
      expect(mintConsumerSuit(tmp, tmp, () => undefined).skipped).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('changelog mill fails when the package section is ahead, missing, or empty', () => {
    const write = (name: string, version: string, changelog: string) => {
      const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-changelog-'));
      writeFileSync(path.join(tmp, 'package.json'), `${JSON.stringify({ name, version }, null, 2)}\n`);
      writeFileSync(path.join(tmp, 'CHANGELOG.md'), changelog);
      return tmp;
    };
    const ahead = write('acme-app', '1.2.3', '## [9.9.9] - 2026-01-01\n\n- future\n');
    const missing = write('acme-app', '1.2.3', '## [0.0.1] - 2026-01-01\n\n- old\n');
    const empty = write('acme-app', '1.2.3', '## [1.2.3] - 2026-01-01\n\n### Changes\n');
    const ok = write('acme-app', '1.2.3', '## [Unreleased]\n\n## [1.2.3] - 2026-01-01\n\n- shipped\n');
    try {
      const aheadResult = validateReleaseDocs(ahead);
      expect(aheadResult.ok).toBe(false);
      expect(aheadResult.errors.join('\n')).toContain('top CHANGELOG entry is [9.9.9]');
      const missingResult = validateReleaseDocs(missing);
      expect(missingResult.ok).toBe(false);
      expect(missingResult.errors.join('\n')).toContain('missing ## [1.2.3] section');
      const emptyResult = validateReleaseDocs(empty);
      expect(emptyResult.ok).toBe(false);
      expect(emptyResult.errors.join('\n')).toContain('## [1.2.3] has no bullets');
      const okResult = validateReleaseDocs(ok);
      expect(okResult.ok, okResult.errors.join('\n')).toBe(true);
    } finally {
      rmSync(ahead, { recursive: true, force: true });
      rmSync(missing, { recursive: true, force: true });
      rmSync(empty, { recursive: true, force: true });
      rmSync(ok, { recursive: true, force: true });
    }
  });

  it('validate-release-docs is light unless the milled repo is 0xray with docs-site', () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-light-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '1.2.3' }, null, 2)}\n`,
      );
      writeFileSync(path.join(tmp, 'CHANGELOG.md'), '## [1.2.3] - 2026-09-03\n\n- mill light\n');
      mkdirSync(path.join(tmp, 'docs-site'), { recursive: true });
      const result = validateReleaseDocs(tmp);
      expect(result.mode).toBe('light');
      expect(result.ok, result.errors.join('\n')).toBe(true);
      expect(result.version).toBe('1.2.3');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('stamp creates CHANGELOG when missing; publish mill refuses a nameless package.json', () => {
    expect(read('scripts/foundry/release.mjs')).not.toContain('|| "0xray"');
    expect(read('scripts/foundry/cli.mjs')).toContain('mint');
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-stamp-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '9.9.9' }, null, 2)}\n`,
      );
      const r = spawnSync(process.execPath, ['scripts/foundry/version-manager.mjs', '--artifacts-only'], {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, FOUNDRY_ROOT: tmp },
      });
      expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
      expect(existsSync(path.join(tmp, 'CHANGELOG.md'))).toBe(true);
      expect(readFileSync(path.join(tmp, 'CHANGELOG.md'), 'utf8')).toContain('## [9.9.9]');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }

    const nameless = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-noname-'));
    try {
      writeFileSync(path.join(nameless, 'package.json'), `${JSON.stringify({ version: '1.0.0' }, null, 2)}\n`);
      const pub = spawnSync(
        process.execPath,
        ['scripts/foundry/release.mjs', '--publish-only', '--dry-run'],
        {
          cwd: root,
          encoding: 'utf8',
          env: { ...process.env, FOUNDRY_ROOT: nameless },
        },
      );
      expect(pub.status, `${pub.stdout}${pub.stderr}`).not.toBe(0);
      expect(`${pub.stdout}${pub.stderr}`).toMatch(/name is required/);
    } finally {
      rmSync(nameless, { recursive: true, force: true });
    }
  });
});

describe('foundry mill — inspect organ', () => {
  it('pack-tmp-suit-proof hangar plant + inspect does not costume-dump factory shops', async () => {
    const { mintConsumerSuit } = requireCjs(path.join(root, 'scripts/foundry/mint-suit.cjs')) as {
      mintConsumerSuit: (pkg: string, target: string, log: (...a: unknown[]) => void) => {
        suit: string;
        costume?: boolean;
      };
    };
    const {
      plantHangarFactoryShops,
      proveSuitAfterInstall,
      FACTORY_SHOP_SKILLS,
    } = await import('../../../scripts/node/pack-tmp-suit-proof.mjs');
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-pack-tmp-proof-unit-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '1.0.0' }, null, 2)}\n`,
      );
      const inventory = mintConsumerSuit(root, tmp, () => undefined);
      expect(inventory.costume).toBe(false);
      expect(inventory.suit).toBe('fastened');
      plantHangarFactoryShops(tmp);
      for (const name of FACTORY_SHOP_SKILLS) {
        expect(existsSync(path.join(tmp, `.opencode/skills/${name}/SKILL.md`))).toBe(true);
      }
      const { report } = proveSuitAfterInstall(tmp, path.join(root, 'scripts/foundry'));
      expect(report.ok, JSON.stringify(report.checks, null, 2)).toBe(true);
      const plantVsWorn = report.checks.find((c: { id: string }) => c.id === 'plant-vs-worn') as {
        shopPlant?: string[];
        extraSkills?: string[];
      };
      expect(plantVsWorn?.shopPlant).toEqual(expect.arrayContaining(FACTORY_SHOP_SKILLS));
      expect(plantVsWorn?.extraSkills ?? []).toEqual([]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('inspect accepts factory shop plant with mill plant and still blocks costume dump', async () => {
    const { mintConsumerSuit, FACTORY_SHOP_SKILLS, loadShopPlant, wantsCostume } = requireCjs(
      path.join(root, 'scripts/foundry/mint-suit.cjs'),
    ) as {
      mintConsumerSuit: (
        pkg: string,
        target: string,
        log: (...a: unknown[]) => void,
      ) => { suit: string; costume?: boolean; shopPlant?: { skills: string[] } };
      FACTORY_SHOP_SKILLS: string[];
      loadShopPlant: (dir: string) => string[];
      wantsCostume: (dir: string) => boolean;
    };
    const { inspectSuit } = await import('../../../scripts/foundry/inspect.mjs');
    expect(FACTORY_SHOP_SKILLS).toEqual(['shop-extract', 'shop-witness', 'shop-pin']);
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-shop-plant-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '1.0.0' }, null, 2)}\n`,
      );
      expect(wantsCostume(tmp)).toBe(false);
      expect(loadShopPlant(tmp)).toEqual(FACTORY_SHOP_SKILLS);

      const inventory = mintConsumerSuit(root, tmp, () => undefined);
      expect(inventory.costume).toBe(false);
      expect(inventory.suit).toBe('fastened');
      expect(inventory.shopPlant?.skills).toEqual(FACTORY_SHOP_SKILLS);

      for (const name of FACTORY_SHOP_SKILLS) {
        mkdirSync(path.join(tmp, `.opencode/skills/${name}`), { recursive: true });
        writeFileSync(path.join(tmp, `.opencode/skills/${name}/SKILL.md`), `SHOP ${name}\n`);
      }

      const report = await inspectSuit(tmp, {
        millRoot: root,
        skipLive: true,
        env: { HOME: path.join(tmp, '.lastmile-home') },
        machineHome: '/Users/henry',
      });
      expect(report.ok, JSON.stringify(report.checks, null, 2)).toBe(true);
      const plantVsWorn = report.checks.find((c) => c.id === 'plant-vs-worn') as {
        shopPlant?: string[];
      };
      expect(plantVsWorn?.shopPlant).toEqual(FACTORY_SHOP_SKILLS);
      expect(wantsCostume(tmp)).toBe(false);
      expect(existsSync(path.join(tmp, 'foundry.json'))).toBe(false);

      mkdirSync(path.join(tmp, '.opencode/skills/not-a-suit-skill'), { recursive: true });
      writeFileSync(path.join(tmp, '.opencode/skills/not-a-suit-skill/SKILL.md'), 'LEFTOVER\n');
      expect(() => mintConsumerSuit(root, tmp, () => undefined)).toThrow(/costume dump/);
      const blocked = await inspectSuit(tmp, { millRoot: root, skipLive: true });
      expect(blocked.ok).toBe(false);
      expect(blocked.failed).toContain('plant-vs-worn');
      const extras = blocked.checks.find((c) => c.id === 'plant-vs-worn') as {
        extraSkills?: string[];
      };
      expect(extras.extraSkills).toEqual(['not-a-suit-skill']);
      expect(wantsCostume(tmp)).toBe(false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('foundry.json shopPlant names extra shops; undeclared shop-* stays a dump', async () => {
    const { mintConsumerSuit, loadShopPlant } = requireCjs(
      path.join(root, 'scripts/foundry/mint-suit.cjs'),
    ) as {
      mintConsumerSuit: (pkg: string, target: string, log: (...a: unknown[]) => void) => unknown;
      loadShopPlant: (dir: string) => string[];
    };
    const { inspectSuit } = await import('../../../scripts/foundry/inspect.mjs');
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-shop-declared-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '1.0.0' }, null, 2)}\n`,
      );
      mkdirSync(path.join(tmp, '.opencode/skills/shop-custom'), { recursive: true });
      writeFileSync(path.join(tmp, '.opencode/skills/shop-custom/SKILL.md'), 'CUSTOM SHOP\n');
      expect(() => mintConsumerSuit(root, tmp, () => undefined)).toThrow(/costume dump/);

      writeFileSync(
        path.join(tmp, 'foundry.json'),
        `${JSON.stringify({ shopPlant: ['shop-custom'] }, null, 2)}\n`,
      );
      expect(loadShopPlant(tmp)).toEqual(
        expect.arrayContaining(['shop-extract', 'shop-witness', 'shop-pin', 'shop-custom']),
      );
      const inventory = mintConsumerSuit(root, tmp, () => undefined) as {
        costume?: boolean;
        shopPlant?: { skills: string[] };
      };
      expect(inventory.costume).toBe(false);
      expect(inventory.shopPlant?.skills).toEqual(
        expect.arrayContaining(['shop-custom', 'shop-extract']),
      );
      const report = await inspectSuit(tmp, { millRoot: root, skipLive: true });
      expect(report.ok, JSON.stringify(report.checks, null, 2)).toBe(true);

      mkdirSync(path.join(tmp, 'plant/shops/shop-from-dir'), { recursive: true });
      writeFileSync(path.join(tmp, 'plant/shops/shop-from-dir/SKILL.md'), 'DIR SHOP\n');
      writeFileSync(
        path.join(tmp, 'foundry.json'),
        `${JSON.stringify({ shopPlant: { skills: ['shop-custom'], dir: 'plant/shops' } }, null, 2)}\n`,
      );
      expect(loadShopPlant(tmp)).toEqual(
        expect.arrayContaining(['shop-custom', 'shop-from-dir', 'shop-extract']),
      );
      expect(loadShopPlant(tmp)).not.toContain('../etc');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('mint allows a catalog skill and still fails a name outside the catalog', () => {
    const { mintConsumerSuit } = requireCjs(path.join(root, 'scripts/foundry/mint-suit.cjs')) as {
      mintConsumerSuit: (pkg: string, target: string, log: (...a: unknown[]) => void) => unknown;
    };
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-inspect-dump-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '1.0.0' }, null, 2)}\n`,
      );
      mkdirSync(path.join(tmp, '.opencode/skills/enforcer'), { recursive: true });
      writeFileSync(path.join(tmp, '.opencode/skills/enforcer/SKILL.md'), 'LEFTOVER\n');
      const kept = mintConsumerSuit(root, tmp, () => undefined) as { costume?: boolean };
      expect(kept.costume).toBe(false);
      expect(readFileSync(path.join(tmp, '.opencode/skills/enforcer/SKILL.md'), 'utf8')).toBe('LEFTOVER\n');
      mkdirSync(path.join(tmp, '.opencode/skills/not-a-suit-skill'), { recursive: true });
      writeFileSync(path.join(tmp, '.opencode/skills/not-a-suit-skill/SKILL.md'), 'NO\n');
      expect(() => mintConsumerSuit(root, tmp, () => undefined)).toThrow(/costume dump/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('listSkillNamesAt counts a linked skill directory and skips a broken link', () => {
    const { listSkillNamesAt } = requireCjs(path.join(root, 'scripts/foundry/mint-suit.cjs')) as {
      listSkillNamesAt: (dir: string) => string[];
    };
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-skill-link-'));
    try {
      const real = path.join(tmp, 'real-enforcer');
      mkdirSync(real, { recursive: true });
      writeFileSync(path.join(real, 'SKILL.md'), 'ENFORCER\n');
      const skills = path.join(tmp, 'skills');
      mkdirSync(skills);
      symlinkSync(real, path.join(skills, 'enforcer'), 'dir');
      symlinkSync(path.join(tmp, 'missing'), path.join(skills, 'gone'), 'dir');
      expect(listSkillNamesAt(skills)).toEqual(['enforcer']);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('inspect GET tarball is HTTP 200; metadata-only is a fail; isolated HOME refuses machine grok', async () => {
    const { npmTarballUrl, isIsolatedHome, wouldClobberMachineGrok, inspectSuit, checkLivePut } =
      await import('../../../scripts/foundry/inspect.mjs');
    expect(npmTarballUrl('0xray', '4.0.4')).toBe('https://registry.npmjs.org/0xray/-/0xray-4.0.4.tgz');
    expect(npmTarballUrl('@0xray/foundry', '0.1.6')).toBe(
      'https://registry.npmjs.org/@0xray/foundry/-/foundry-0.1.6.tgz',
    );
    expect(npmTarballUrl('@0xray/review-suit', '0.0.1')).toBe(
      'https://registry.npmjs.org/@0xray/review-suit/-/review-suit-0.0.1.tgz',
    );
    const { machineHome } = requireCjs(path.join(root, 'scripts/foundry/mint-suit.cjs')) as {
      machineHome: () => string;
    };
    const passwd = machineHome();
    expect(isIsolatedHome({ HOME: '/tmp/lastmile-home' }, passwd)).toBe(true);
    expect(isIsolatedHome({ HOME: passwd }, passwd)).toBe(false);
    expect(isIsolatedHome({ HOME: '/tmp/lastmile-home' }, '/Users/henry')).toBe(true);
    expect(isIsolatedHome({ HOME: '/Users/henry' }, '/Users/henry')).toBe(false);
    expect(
      wouldClobberMachineGrok(
        '/Users/henry/.grok/plugins/0xray',
        { HOME: '/tmp/lastmile-home' },
        '/Users/henry',
      ),
    ).toBe(true);
    expect(
      wouldClobberMachineGrok(
        '/tmp/lastmile-home/.grok/plugins/0xray',
        { HOME: '/tmp/lastmile-home' },
        '/Users/henry',
      ),
    ).toBe(false);

    const liveOk = await checkLivePut(
      [{ name: '0xray', version: '4.0.4' }],
      async () => ({ status: 200 }) as Response,
    );
    expect(liveOk[0]?.ok).toBe(true);
    const live404 = await checkLivePut(
      [{ name: '0xray', version: '4.0.4' }],
      async () => ({ status: 404 }) as Response,
    );
    expect(live404[0]?.ok).toBe(false);

    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-inspect-run-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '1.0.0' }, null, 2)}\n`,
      );
      const { mintConsumerSuit } = requireCjs(path.join(root, 'scripts/foundry/mint-suit.cjs')) as {
        mintConsumerSuit: (pkg: string, target: string, log: (...a: unknown[]) => void) => unknown;
      };
      mintConsumerSuit(root, tmp, () => undefined);
      const report = await inspectSuit(tmp, {
        millRoot: root,
        skipLive: true,
        env: { HOME: path.join(tmp, '.lastmile-home') },
        machineHome: '/Users/henry',
      });
      expect(report.ok, JSON.stringify(report.checks, null, 2)).toBe(true);
      expect(report.checks.map((c) => c.id)).toEqual([
        'diff',
        'plant-vs-worn',
        'receipt',
        'ci',
        'live-put',
        'isolated-home',
        'machinePlugin',
        'harness',
      ]);
      const isolatedHome = report.checks.find((c) => c.id === 'isolated-home') as {
        isolated?: boolean;
        dest?: string;
        dests?: string[];
        machinePlugin?: string;
      };
      expect(isolatedHome.isolated).toBe(true);
      expect(isolatedHome.dest).toBe(path.join(tmp, '.grok', 'plugins', '0xray'));
      expect(isolatedHome.machinePlugin).toBe('/Users/henry/.grok/plugins/0xray');
      expect(isolatedHome.dests).toEqual(
        expect.arrayContaining([
          path.join(tmp, '.grok', 'plugins', '0xray'),
          path.join(tmp, '.lastmile-home', '.grok', 'plugins', '0xray'),
        ]),
      );
      const shared = await inspectSuit(tmp, {
        millRoot: root,
        skipLive: true,
        env: { HOME: '/Users/henry' },
        machineHome: '/Users/henry',
      });
      expect(shared.ok, JSON.stringify(shared.checks, null, 2)).toBe(true);
      const sharedHome = shared.checks.find((c) => c.id === 'isolated-home') as {
        ok?: boolean;
        isolated?: boolean;
        dest?: string;
        dests?: string[];
        machinePlugin?: string;
      };
      expect(sharedHome.isolated).toBe(false);
      expect(sharedHome.dest).toBe(path.join(tmp, '.grok', 'plugins', '0xray'));
      expect(sharedHome.machinePlugin).toBe('/Users/henry/.grok/plugins/0xray');
      expect(sharedHome.dest).not.toBe(sharedHome.machinePlugin);
      expect(sharedHome.dests).toEqual([path.join(tmp, '.grok', 'plugins', '0xray')]);
      expect(sharedHome.ok).toBe(true);

      const machineWithPlugin = mkdtempSync(path.join(os.tmpdir(), 'xray-machine-plugin-'));
      mkdirSync(path.join(machineWithPlugin, '.grok', 'plugins', '0xray'), { recursive: true });
      try {
        const stained = await inspectSuit(tmp, {
          millRoot: root,
          skipLive: true,
          env: { HOME: machineWithPlugin },
          machineHome: machineWithPlugin,
        });
        const stainedHome = stained.checks.find((c) => c.id === 'isolated-home') as {
          ok?: boolean;
          isolated?: boolean;
          detail?: string;
        };
        const stainedPlugin = stained.checks.find((c) => c.id === 'machinePlugin') as {
          ok?: boolean;
          detail?: string;
          hits?: string[];
        };
        // An install that names no project serves the local foundry. It passes.
        expect(stained.ok, JSON.stringify(stained.checks, null, 2)).toBe(true);
        expect(stained.failed).not.toContain('machinePlugin');
        expect((stained as { warnings?: string[] }).warnings).toEqual([]);
        expect(stainedHome.ok).toBe(true);
        expect(stainedHome.isolated).toBe(false);
        expect(stainedHome.detail).toBeUndefined();
        expect(stainedPlugin.ok).toBe(true);
        expect(stainedPlugin.detail).toBeUndefined();
        expect(stainedPlugin.hits).toEqual([path.join(machineWithPlugin, '.grok', 'plugins', '0xray')]);
        const strictEmpty = await inspectSuit(tmp, {
          millRoot: root,
          skipLive: true,
          env: { HOME: machineWithPlugin, FOUNDRY_MACHINE_PLUGIN: 'strict' },
          machineHome: machineWithPlugin,
        });
        expect(strictEmpty.ok).toBe(false);
        expect(strictEmpty.failed).toContain('machinePlugin');
        const isolatedStained = await inspectSuit(tmp, {
          millRoot: root,
          skipLive: true,
          env: { HOME: path.join(tmp, '.lastmile-home') },
          machineHome: machineWithPlugin,
        });
        const isolatedHomeStained = isolatedStained.checks.find((c) => c.id === 'isolated-home') as {
          ok?: boolean;
          isolated?: boolean;
        };
        expect(isolatedHomeStained.ok).toBe(true);
        expect(isolatedHomeStained.isolated).toBe(true);
        expect(isolatedStained.ok).toBe(true);
        expect(isolatedStained.failed).toEqual([]);
        rmSync(path.join(machineWithPlugin, '.grok', 'plugins', '0xray'), { recursive: true, force: true });
        mkdirSync(path.join(machineWithPlugin, '.grok', 'plugins', '0xray-alt'), { recursive: true });
        const alt = await inspectSuit(tmp, {
          millRoot: root,
          skipLive: true,
          env: { HOME: machineWithPlugin },
          machineHome: machineWithPlugin,
        });
        expect(alt.ok).toBe(true);
        expect(alt.failed).not.toContain('machinePlugin');
        expect((alt as { warnings?: string[] }).warnings).toEqual([]);
        const altHome = alt.checks.find((c) => c.id === 'isolated-home') as { ok?: boolean; isolated?: boolean };
        expect(altHome.ok).toBe(true);
        expect(altHome.isolated).toBe(false);
        rmSync(path.join(machineWithPlugin, '.grok', 'plugins', '0xray-alt'), { recursive: true, force: true });
        const pinned = path.join(machineWithPlugin, '.grok', 'plugins', '0xray');
        mkdirSync(pinned, { recursive: true });
        const pin = (rootPin: string) =>
          writeFileSync(
            path.join(pinned, '.mcp.json'),
            JSON.stringify({ mcpServers: { 'xray-enforcer': { env: { XRAY_ROOT: rootPin } } } }),
          );
        pin(tmp);
        const same = await inspectSuit(tmp, { millRoot: root, skipLive: true, env: { HOME: machineWithPlugin }, machineHome: machineWithPlugin });
        expect(same.ok, JSON.stringify(same.checks, null, 2)).toBe(true);
        expect((same as { warnings?: string[] }).warnings).toEqual([]);
        pin('/home/box/other-seat');
        const other = await inspectSuit(tmp, { millRoot: root, skipLive: true, env: { HOME: machineWithPlugin }, machineHome: machineWithPlugin });
        expect(other.ok).toBe(true);
        expect(other.failed).not.toContain('machinePlugin');
        expect((other as { warnings?: string[] }).warnings).toEqual(['machinePlugin']);
        const otherPlugin = other.checks.find((c) => c.id === 'machinePlugin') as { detail?: string };
        expect(otherPlugin.detail).toMatch(/points at another project/);
        expect(otherPlugin.detail).not.toMatch(/rm -rf/);
        // Launcher paths count too: no XRAY_ROOT pin, but the servers run another checkout.
        const launcher = (arg: string) =>
          writeFileSync(
            path.join(pinned, '.mcp.json'),
            JSON.stringify({ mcpServers: { repertoire: { command: 'node', args: [arg], env: {} } } }),
          );
        launcher('/home/box/other-seat/node_modules/0xray/scripts/node/mcp-launch.cjs');
        const viaLauncher = await inspectSuit(tmp, { millRoot: root, skipLive: true, env: { HOME: machineWithPlugin }, machineHome: machineWithPlugin });
        expect(viaLauncher.ok).toBe(true);
        expect((viaLauncher as { warnings?: string[] }).warnings).toEqual(['machinePlugin']);
        launcher('/tmp/xray-setup-nogit-abc/node_modules/@0xray/repertoire/dist/mcp/server.js');
        const viaDeadRoot = await inspectSuit(tmp, { millRoot: root, skipLive: true, env: { HOME: machineWithPlugin }, machineHome: machineWithPlugin });
        expect(viaDeadRoot.ok).toBe(true);
        expect((viaDeadRoot as { warnings?: string[] }).warnings).toEqual(['machinePlugin']);
        launcher(path.join(tmp, 'node_modules', '0xray', 'scripts', 'node', 'mcp-launch.cjs'));
        const ownLauncher = await inspectSuit(tmp, { millRoot: root, skipLive: true, env: { HOME: machineWithPlugin }, machineHome: machineWithPlugin });
        expect(ownLauncher.ok, JSON.stringify(ownLauncher.checks, null, 2)).toBe(true);
        expect((ownLauncher as { warnings?: string[] }).warnings).toEqual([]);
        // An isolated HOME still warns when the machine plugin points at another project.
        launcher('/home/box/other-seat/node_modules/0xray/scripts/node/mcp-launch.cjs');
        const isolatedOther = await inspectSuit(tmp, { millRoot: root, skipLive: true, env: { HOME: path.join(tmp, '.lastmile-home') }, machineHome: machineWithPlugin });
        expect(isolatedOther.ok, JSON.stringify(isolatedOther.checks, null, 2)).toBe(true);
        expect((isolatedOther as { warnings?: string[] }).warnings).toEqual(['machinePlugin']);
        const ignored = await inspectSuit(tmp, {
          millRoot: root,
          skipLive: true,
          env: { HOME: machineWithPlugin, FOUNDRY_MACHINE_PLUGIN: 'ignore' },
          machineHome: machineWithPlugin,
        });
        expect(ignored.ok).toBe(true);
        expect(ignored.failed).not.toContain('machinePlugin');
        expect((ignored as { warnings?: string[] }).warnings).not.toContain('machinePlugin');
      } finally {
        rmSync(machineWithPlugin, { recursive: true, force: true });
      }
      const receipt = JSON.parse(
        readFileSync(path.join(tmp, '.xray/foundry-inventory.json'), 'utf8'),
      ) as { dna: string };
      expect(report.dna).toBe(receipt.dna);
      expect(report.pack).toBe('0xray-suit');
      expect(receipt.dna).toMatch(/^0x[0-9a-f]{64}$/);
      const { inventoryDna } = requireCjs(path.join(root, 'scripts/foundry/mill-dna.cjs')) as {
        inventoryDna: (inv: Record<string, unknown>) => string;
      };
      expect(inventoryDna({ consumer: { name: 'acme', version: '1.0.0' }, suit: 'overlay' })).toBe(
        '0x8e4801128164478c23726a44b13e6b5bebb9187050ad484495a0ea4718b44424',
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('live-put probes public consumer tarball; private strangers stay off the GET list', async () => {
    const { packagesToProbe, inspectSuit } = await import('../../../scripts/foundry/inspect.mjs');
    const publicDir = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-probe-public-'));
    const privateDir = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-probe-private-'));
    try {
      mkdirSync(path.join(publicDir, '.xray'), { recursive: true });
      writeFileSync(
        path.join(publicDir, 'package.json'),
        `${JSON.stringify({ name: '@0xray/review-suit', version: '0.0.1', private: false }, null, 2)}\n`,
      );
      writeFileSync(
        path.join(publicDir, '.xray/foundry-inventory.json'),
        `${JSON.stringify({
          mill: { name: '@0xray/foundry', version: '0.1.7' },
          consumer: { name: '@0xray/review-suit', version: '0.0.1' },
        }, null, 2)}\n`,
      );
      const publicPkgs = packagesToProbe(publicDir);
      expect(publicPkgs).toEqual(
        expect.arrayContaining([
          { name: '@0xray/foundry', version: '0.1.7' },
          { name: '@0xray/review-suit', version: '0.0.1', role: 'consumer' },
        ]),
      );

      mkdirSync(path.join(privateDir, '.xray'), { recursive: true });
      writeFileSync(
        path.join(privateDir, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '1.0.0', private: true }, null, 2)}\n`,
      );
      writeFileSync(
        path.join(privateDir, '.xray/foundry-inventory.json'),
        `${JSON.stringify({
          mill: { name: '@0xray/foundry', version: '0.1.7' },
          consumer: { name: 'acme-app', version: '1.0.0' },
        }, null, 2)}\n`,
      );
      const privatePkgs = packagesToProbe(privateDir);
      expect(privatePkgs).toEqual([{ name: '@0xray/foundry', version: '0.1.7' }]);

      const fetched: string[] = [];
      await inspectSuit(publicDir, {
        millRoot: root,
        skipLive: false,
        fetch: async (url: string) => {
          fetched.push(String(url));
          return { status: 200 } as Response;
        },
      });
      expect(fetched).toContain(
        'https://registry.npmjs.org/@0xray/review-suit/-/review-suit-0.0.1.tgz',
      );
    } finally {
      rmSync(publicDir, { recursive: true, force: true });
      rmSync(privateDir, { recursive: true, force: true });
    }
  });

  it('live-put skips a 404 for an unpublished consumer and still fails a 404 for 0xray', async () => {
    const { inspectSuit } = await import('../../../scripts/foundry/inspect.mjs');
    const { mintConsumerSuit } = requireCjs(path.join(root, 'scripts/foundry/mint-suit.cjs')) as {
      mintConsumerSuit: (pkg: string, target: string, log: (...a: unknown[]) => void) => unknown;
    };
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-unpublished-'));
    const machine = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-machine-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'cold', version: '1.0.0' }, null, 2)}\n`,
      );
      mintConsumerSuit(root, tmp, () => undefined);
      const env = { HOME: path.join(tmp, '.lastmile-home') };
      const pass = await inspectSuit(tmp, {
        millRoot: root,
        skipLive: false,
        env,
        machineHome: machine,
        fetch: async (url: string) =>
          ({ status: String(url).includes('/cold-') ? 404 : 200 }) as Response,
      });
      expect(pass.ok, JSON.stringify(pass.checks, null, 2)).toBe(true);
      const live = pass.checks.find((c) => c.id === 'live-put') as {
        packages?: Array<{ name?: string; ok?: boolean; skipped?: boolean; status?: number }>;
      };
      const cold = live.packages?.find((pkg) => pkg.name === 'cold');
      expect(cold?.status).toBe(404);
      expect(cold?.ok).toBe(true);
      expect(cold?.skipped).toBe(true);
      const xray = live.packages?.find((pkg) => pkg.name === '0xray');
      expect(xray?.ok).toBe(true);

      const red = await inspectSuit(tmp, {
        millRoot: root,
        skipLive: false,
        env,
        machineHome: machine,
        fetch: async () => ({ status: 404 }) as Response,
      });
      expect(red.ok).toBe(false);
      expect(red.failed).toContain('live-put');
      const redLive = red.checks.find((c) => c.id === 'live-put') as {
        packages?: Array<{ name?: string; ok?: boolean; skipped?: boolean }>;
      };
      expect(redLive.packages?.find((pkg) => pkg.name === '0xray')?.ok).toBe(false);
      expect(redLive.packages?.find((pkg) => pkg.name === 'cold')?.skipped).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
      rmSync(machine, { recursive: true, force: true });
    }
  });

  it('CLI mint runs inspect after overlay; --skip-live keeps unit mills offline', () => {
    expect(read('scripts/foundry/mint.mjs')).toContain('inspectSuit');
    expect(read('scripts/foundry/cli.mjs')).toContain('inspect: { script: "inspect.mjs"');
  });

  it('harness probe is observational: vendor Repertoire is not fasten; hooks.json binds', async () => {
    const { mintConsumerSuit } = requireCjs(path.join(root, 'scripts/foundry/mint-suit.cjs')) as {
      mintConsumerSuit: (pkg: string, target: string, log: (...a: unknown[]) => void) => unknown;
    };
    const { probeHarness, classifyHarnessProfile, parseInspectArgs, inspectSuit } = await import(
      '../../../scripts/foundry/inspect.mjs'
    );
    expect(classifyHarnessProfile({ hooksBound: false, repertoireFastened: false, stationPresent: false })).toBe(
      'bare',
    );
    expect(classifyHarnessProfile({ hooksBound: true, repertoireFastened: true, stationPresent: false })).toBe(
      'suited',
    );
    expect(classifyHarnessProfile({ hooksBound: true, repertoireFastened: false, stationPresent: false })).toBe(
      'partial',
    );
    expect(parseInspectArgs(['--skip-live', '--go', '--require-harness=bare', '--goal=arm-b'])).toEqual({
      skipLive: true,
      go: true,
      goOut: null,
      requireHarness: 'bare',
      goal: 'arm-b',
    });

    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-harness-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '1.0.0' }, null, 2)}\n`,
      );
      mintConsumerSuit(root, tmp, () => undefined);
      mkdirSync(path.join(tmp, 'vendor/@0xray/repertoire'), { recursive: true });
      const bare = probeHarness(tmp);
      expect(bare.profile).toBe('bare');
      expect(bare.hooks.bound).toBe(false);
      expect(bare.repertoire.fastened).toBe(false);
      expect(bare.repertoire.vendorSource).toBe(true);
      expect(bare.repertoire.packedVendor).toBe(false);

      const packedRoot = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-packed-rep-'));
      try {
        writeFileSync(path.join(packedRoot, 'package.json'), `${JSON.stringify({ name: 'cold', version: '1.0.0' })}\n`);
        const packedPkg = path.join(packedRoot, 'node_modules', '0xray', 'vendor', '@0xray', 'repertoire');
        mkdirSync(packedPkg, { recursive: true });
        writeFileSync(
          path.join(packedPkg, 'package.json'),
          `${JSON.stringify({ name: '@0xray/repertoire', version: '0.2.9' })}\n`,
        );
        const packed = probeHarness(packedRoot);
        expect(packed.repertoire.nodeModules).toBe(false);
        expect(packed.repertoire.vendorSource).toBe(false);
        expect(packed.repertoire.packedVendor).toBe(true);
        expect(packed.repertoire.fastened).toBe(true);
      } finally {
        rmSync(packedRoot, { recursive: true, force: true });
      }

      mkdirSync(path.join(tmp, '.cursor'), { recursive: true });
      writeFileSync(
        path.join(tmp, '.cursor/hooks.json'),
        `${JSON.stringify({ version: 1, hooks: { preToolUse: [{ command: 'true' }] } }, null, 2)}\n`,
      );
      expect(probeHarness(tmp).profile).toBe('partial');

      mkdirSync(path.join(tmp, 'node_modules/@0xray/repertoire'), { recursive: true });
      const suited = probeHarness(tmp);
      expect(suited.profile).toBe('suited');
      expect(suited.repertoire.fastened).toBe(true);

      const inspectOpts = {
        millRoot: root,
        skipLive: true,
        env: { HOME: path.join(tmp, '.lastmile-home') },
        machineHome: '/Users/henry',
      };
      const gated = await inspectSuit(tmp, {
        ...inspectOpts,
        requireHarness: 'bare',
        go: true,
        goal: 'KILLER-DUAL Arm B',
      });
      expect(gated.ok).toBe(false);
      expect(gated.failed).toContain('harness');
      expect(gated.go?.kind).toBe('forge-go');
      expect(gated.go?.profile).toBe('suited');
      expect(gated.go?.ok).toBe(false);

      rmSync(path.join(tmp, '.cursor/hooks.json'));
      rmSync(path.join(tmp, 'node_modules/@0xray/repertoire'), { recursive: true, force: true });
      const goBare = await inspectSuit(tmp, {
        ...inspectOpts,
        requireHarness: 'bare',
        go: true,
        goal: 'KILLER-DUAL Arm B',
      });
      expect(goBare.ok, JSON.stringify(goBare.checks, null, 2)).toBe(true);
      expect(goBare.go?.profile).toBe('bare');
      expect(goBare.go?.hooksBound).toBe(false);
      expect(goBare.go?.repertoireFastened).toBe(false);
      expect(goBare.go?.ok).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('foundry mill — flesh', () => {
  it('live release is opt-in; dry-run stays free', () => {
    const src = read('scripts/foundry/release.mjs');
    expect(src).toContain('FOUNDRY_RELEASE');
    expect(src).toContain('--i-mean-it');
    expect(src).toMatch(/live = \(publishOnly \|\| Boolean\(releaseType\)\) && !dryRun/);
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-trap-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '1.0.0' }, null, 2)}\n`,
      );
      const env = { ...process.env, FOUNDRY_ROOT: tmp };
      delete env.FOUNDRY_RELEASE;
      const blocked = spawnSync(process.execPath, ['scripts/foundry/release.mjs', 'patch'], {
        cwd: root,
        encoding: 'utf8',
        env,
      });
      expect(blocked.status, `${blocked.stdout}${blocked.stderr}`).not.toBe(0);
      expect(`${blocked.stdout}${blocked.stderr}`).toMatch(/--i-mean-it|FOUNDRY_RELEASE/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('stamp inserts the version after [Unreleased]', () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-unreleased-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '1.2.4' }, null, 2)}\n`,
      );
      writeFileSync(
        path.join(tmp, 'CHANGELOG.md'),
        '# Changelog\n\n## [Unreleased]\n\n- pending\n\n## [1.2.3] - 2026-01-01\n\n- old\n',
      );
      const r = spawnSync(process.execPath, ['scripts/foundry/version-manager.mjs', '--artifacts-only'], {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, FOUNDRY_ROOT: tmp },
      });
      expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
      const log = readFileSync(path.join(tmp, 'CHANGELOG.md'), 'utf8');
      expect(log.indexOf('## [Unreleased]')).toBeGreaterThan(-1);
      expect(log).toContain('- pending');
      expect(log).toContain('## [1.2.4]');
      expect(log.indexOf('## [Unreleased]')).toBeLessThan(log.indexOf('## [1.2.4]'));
      expect(log.indexOf('## [1.2.4]')).toBeLessThan(log.indexOf('## [1.2.3]'));
      const unreleasedBody = log.slice(log.indexOf('## [Unreleased]'), log.indexOf('## [1.2.4]'));
      expect(unreleasedBody).not.toContain('- pending');
      expect(log.slice(log.indexOf('## [1.2.4]'), log.indexOf('## [1.2.3]'))).toContain('- pending');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('the exo repo refuses a stamp that did not come from release.mjs', () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-exo-stamp-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: '0xray', version: '1.2.3' }, null, 2)}\n`,
      );
      mkdirSync(path.join(tmp, 'docs-site'));
      const env = { ...process.env, FOUNDRY_ROOT: tmp };
      delete env.FOUNDRY_VIA_RELEASE;
      const stamp = spawnSync(process.execPath, ['scripts/foundry/version-manager.mjs', '--artifacts-only'], {
        cwd: root,
        encoding: 'utf8',
        env,
      });
      expect(stamp.status, `${stamp.stdout}${stamp.stderr}`).not.toBe(0);
      expect(`${stamp.stdout}${stamp.stderr}`).toMatch(/scripts\/foundry\/release\.mjs/);
      const bump = spawnSync(
        process.execPath,
        ['scripts/foundry/reconcile-version.mjs', 'patch', '--apply'],
        { cwd: root, encoding: 'utf8', env },
      );
      expect(bump.status, `${bump.stdout}${bump.stderr}`).not.toBe(0);
      expect(`${bump.stdout}${bump.stderr}`).toMatch(/scripts\/foundry\/release\.mjs/);
      expect(`${stamp.stdout}${stamp.stderr}`).not.toMatch(/--publish-only/);
      expect(`${bump.stdout}${bump.stderr}`).not.toMatch(/--publish-only/);
      expect(readFileSync(path.join(tmp, 'package.json'), 'utf8')).toContain('"version": "1.2.3"');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('packed mill tarball mints overlay onto a stranger cwd', () => {
    const packDir = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-pack-'));
    const unpackDir = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-unpack-'));
    const consumer = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-packed-mint-'));
    try {
      const pack = spawnSync('npm', ['pack', '--pack-destination', packDir], {
        cwd: path.join(root, 'scripts/foundry'),
        encoding: 'utf8',
      });
      expect(pack.status, `${pack.stdout}${pack.stderr}`).toBe(0);
      const tgz = readdirSync(packDir).find((f) => f.endsWith('.tgz'));
      expect(tgz).toBeTruthy();
      const tar = spawnSync('tar', ['-xzf', path.join(packDir, tgz as string), '-C', unpackDir], {
        encoding: 'utf8',
      });
      expect(tar.status, `${tar.stdout}${tar.stderr}`).toBe(0);
      const millRoot = path.join(unpackDir, 'package');
      expect(existsSync(path.join(millRoot, 'cli.js'))).toBe(true);
      expect(existsSync(path.join(millRoot, 'mint-suit.cjs'))).toBe(true);

      writeFileSync(
        path.join(consumer, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '3.0.0' }, null, 2)}\n`,
      );
      mkdirSync(path.join(consumer, 'xray'), { recursive: true });
      mkdirSync(path.join(consumer, '.xray'), { recursive: true });
      mkdirSync(path.join(consumer, 'src/skills/acme-tool'), { recursive: true });
      mkdirSync(path.join(consumer, '.opencode/skills/enforcer'), { recursive: true });
      writeFileSync(
        path.join(consumer, 'xray/features.json'),
        `${JSON.stringify({ suit_temperament: { profile: 'strict' } }, null, 2)}\n`,
      );
      writeFileSync(
        path.join(consumer, '.xray/features.json'),
        `${JSON.stringify({ suit_temperament: { profile: 'guided' }, token_optimization: { enabled: true } }, null, 2)}\n`,
      );
      writeFileSync(path.join(consumer, 'src/skills/acme-tool/SKILL.md'), 'CONSUMER ACME\n');
      writeFileSync(path.join(consumer, '.opencode/skills/enforcer/SKILL.md'), 'MILL GARMENT\n');

      const mintDump = spawnSync(process.execPath, [path.join(millRoot, 'cli.js'), 'mint', '--skip-live'], {
        cwd: consumer,
        encoding: 'utf8',
        env: { ...process.env, FOUNDRY_ROOT: consumer },
      });
      expect(mintDump.status, `${mintDump.stdout}${mintDump.stderr}`).toBe(1);
      expect(`${mintDump.stdout}${mintDump.stderr}`).toMatch(/costume dump/);

      writeFileSync(
        path.join(consumer, 'foundry.json'),
        `${JSON.stringify({ costume: true }, null, 2)}\n`,
      );
      const mint = spawnSync(process.execPath, [path.join(millRoot, 'cli.js'), 'mint', '--skip-live'], {
        cwd: consumer,
        encoding: 'utf8',
        env: { ...process.env, FOUNDRY_ROOT: consumer },
      });
      expect(mint.status, `${mint.stdout}${mint.stderr}`).toBe(0);
      const features = JSON.parse(readFileSync(path.join(consumer, '.xray/features.json'), 'utf8')) as {
        suit_temperament: { profile: string };
        token_optimization?: { enabled: boolean };
      };
      expect(features.suit_temperament.profile).toBe('strict');
      expect(features.token_optimization?.enabled).toBe(true);
      expect(readFileSync(path.join(consumer, '.opencode/skills/acme-tool/SKILL.md'), 'utf8')).toBe(
        'CONSUMER ACME\n',
      );
      expect(readFileSync(path.join(consumer, '.opencode/skills/enforcer/SKILL.md'), 'utf8')).toBe(
        'MILL GARMENT\n',
      );
      const inventory = JSON.parse(
        readFileSync(path.join(consumer, '.xray/foundry-inventory.json'), 'utf8'),
      ) as { mill: { name: string }; suit: string };
      expect(inventory.mill.name).toBe('@0xray/foundry');
      expect(inventory.suit).toBe('overlay');
    } finally {
      rmSync(packDir, { recursive: true, force: true });
      rmSync(unpackDir, { recursive: true, force: true });
      rmSync(consumer, { recursive: true, force: true });
    }
  });
});

describe('foundry mill — CI and hooks', () => {
  it('GitHub mill CI does not auto-commit reflections or run auto-fix', () => {
    const ci = read('.github/workflows/mill-ci.yml');
    expect(ci).toContain('branches: [main]');
    expect(ci).not.toContain('auto-reflection-generator');
    expect(ci).not.toContain('ci-cd-auto-fix');
    expect(ci).toContain('foundry-mill.test.ts');
    expect(ci).toContain('foundry-sound-plant.test.ts');
    expect(ci).toContain('foundry-blip-plant.test.ts');
    expect(ci).toContain('ffmpeg');
    expect(ci).toContain('npm run lint');
    expect(ci).toContain('npm run typecheck');
    const monitor = read('.github/workflows/mill-monitor.yml');
    expect(monitor).toContain('0xRay CI/CD');
    expect(monitor).toContain('ci-monitor.mjs');
    expect(monitor).toContain("github.event.workflow_run.conclusion != 'cancelled'");
    expect(monitor).toContain('mill-monitor-${{ github.event.workflow_run.head_sha || github.ref }}');
    for (const file of [
      '.github/workflows/enforce-agents-md.yml',
      '.github/workflows/enforce-version-compliance.yml',
      '.github/workflows/codeql.yml',
      '.github/workflows/processor-tests.yml',
      '.github/workflows/hermes-plugin.yml',
    ]) {
      const text = read(file);
      expect(text).toContain('cancel-in-progress: true');
      expect(text).toContain('${{ github.ref }}');
    }
    expect(monitor).toContain('Foundry mill (CI report)');
    expect(existsSync(path.join(root, '.github/workflows/ci-cd-monitor.yml'))).toBe(false);
    expect(read('scripts/node/github-actions-monitor.cjs')).toContain('foundry/ci-monitor.mjs');
    expect(read('scripts/node/ci-cd-auto-fix.cjs')).toContain('foundry/ci-monitor.mjs');
    expect(read('.github/workflows/release.yml')).toContain('scripts/foundry/release.mjs');
  });

  it('ci monitor skips honestly without a GitHub token', () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-ci-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '1.0.0' }, null, 2)}\n`,
      );
      const env = { ...process.env, FOUNDRY_ROOT: tmp };
      delete env.GITHUB_TOKEN;
      delete env.GH_TOKEN;
      delete env.GITHUB_REPOSITORY;
      const r = spawnSync(process.execPath, ['scripts/foundry/ci-monitor.mjs', '--report'], {
        cwd: root,
        encoding: 'utf8',
        env,
      });
      expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
      expect(`${r.stdout}${r.stderr}`).toMatch(/skipped \(no GitHub token\)/);
      const report = JSON.parse(
        readFileSync(path.join(tmp, '.xray/foundry-ci-report.json'), 'utf8'),
      ) as { ci_status: string; issues: unknown[] };
      expect(report.ci_status).toBe('unknown');
      expect(report.issues).toEqual([]);
      const shim = JSON.parse(
        readFileSync(path.join(tmp, '.opencode/logs/ci-cd-monitor-report.json'), 'utf8'),
      ) as { ci_status: string };
      expect(shim.ci_status).toBe('unknown');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('dogfood mill hooks installer is scripts/hooks next to scripts/foundry', () => {
    const installer = resolveHookInstaller(root, millPackageDir());
    expect(installer).toBe(path.join(root, 'scripts/hooks/install-hooks.cjs'));
    expect(installer).toBeTruthy();
    expect(existsSync(path.join(root, 'scripts/hooks/install-hooks.cjs'))).toBe(true);
    expect(read('scripts/foundry/hooks.mjs')).toContain('resolveHookInstaller');
    expect(read('scripts/foundry/hooks.mjs')).not.toContain('millPackageDir(), "..", "hooks"');
  });

  it('packed mill hooks uses the 0xray worn installer, not @0xray/hooks', () => {
    const packDir = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-hooks-pack-'));
    const unpackDir = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-hooks-unpack-'));
    const consumer = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-hooks-consumer-'));
    try {
      const pack = spawnSync('npm', ['pack', '--pack-destination', packDir], {
        cwd: path.join(root, 'scripts/foundry'),
        encoding: 'utf8',
      });
      expect(pack.status, `${pack.stdout}${pack.stderr}`).toBe(0);
      const tgz = readdirSync(packDir).find((f) => f.endsWith('.tgz'));
      expect(tgz).toBeTruthy();
      const tar = spawnSync('tar', ['-xzf', path.join(packDir, tgz as string), '-C', unpackDir], {
        encoding: 'utf8',
      });
      expect(tar.status, `${tar.stdout}${tar.stderr}`).toBe(0);
      const millRoot = path.join(unpackDir, 'package');
      expect(existsSync(path.join(millRoot, '..', 'hooks', 'install-hooks.cjs'))).toBe(false);

      writeFileSync(
        path.join(consumer, 'package.json'),
        `${JSON.stringify({ name: 'acme-mill', version: '0.0.1' }, null, 2)}\n`,
      );
      const missing = spawnSync(process.execPath, [path.join(millRoot, 'cli.js'), 'hooks'], {
        cwd: consumer,
        encoding: 'utf8',
        env: { ...process.env, FOUNDRY_ROOT: consumer },
      });
      expect(missing.status, `${missing.stdout}${missing.stderr}`).not.toBe(0);
      expect(`${missing.stdout}${missing.stderr}`).toMatch(/no install-hooks\.cjs/);
      expect(`${missing.stdout}${missing.stderr}`).not.toMatch(/@0xray\/hooks/);

      mkdirSync(path.join(consumer, 'node_modules/0xray/scripts/hooks'), { recursive: true });
      writeFileSync(
        path.join(consumer, 'node_modules/0xray/scripts/hooks/install-hooks.cjs'),
        'process.stdout.write(`mill-hooks ${process.cwd()}\\n`);\n',
      );
      const ok = spawnSync(process.execPath, [path.join(millRoot, 'cli.js'), 'hooks'], {
        cwd: consumer,
        encoding: 'utf8',
        env: { ...process.env, FOUNDRY_ROOT: consumer },
      });
      expect(ok.status, `${ok.stdout}${ok.stderr}`).toBe(0);
      expect(`${ok.stdout}${ok.stderr}`).toMatch(/mill-hooks /);
      expect(`${ok.stdout}${ok.stderr}`).toContain(path.basename(consumer));
    } finally {
      rmSync(packDir, { recursive: true, force: true });
      rmSync(unpackDir, { recursive: true, force: true });
      rmSync(consumer, { recursive: true, force: true });
    }
  });
});

describe('foundry mill — Docusaurus / Pages', () => {
  it('does not clobber the Docusaurus homepage with a static 3.x landing', () => {
    expect(existsSync(path.join(root, 'docs-site/static/index.html'))).toBe(false);
    const pkg = JSON.parse(read('docs-site/package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts.build).toBe('docusaurus build');
    expect(pkg.scripts.build).not.toContain('static/index.html');
    const home = read('docs-site/src/pages/index.tsx');
    expect(home).toContain('useBaseUrl');
    expect(home).toContain('httpEquiv');
    expect(home).not.toContain('from \'@docusaurus/router\'');
    expect(existsSync(path.join(root, 'docs-site/static/.nojekyll'))).toBe(true);
  });

  it('docs-build is mill; stranger mills skip; deploy uses the mill', () => {
    expect(read('scripts/foundry/cli.mjs')).toContain('docs-build.mjs');
    expect(read('.github/workflows/deploy-docs.yml')).toContain('scripts/foundry/docs-build.mjs');
    expect(read('.github/workflows/mill-ci.yml')).toContain('scripts/foundry/docs-build.mjs');
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'xray-foundry-docs-'));
    try {
      writeFileSync(
        path.join(tmp, 'package.json'),
        `${JSON.stringify({ name: 'acme-app', version: '1.0.0' }, null, 2)}\n`,
      );
      mkdirSync(path.join(tmp, 'docs-site'));
      const r = spawnSync(process.execPath, ['scripts/foundry/docs-build.mjs'], {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, FOUNDRY_ROOT: tmp },
      });
      expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
      expect(`${r.stdout}${r.stderr}`).toMatch(/skipped \(not 0xray exo/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
