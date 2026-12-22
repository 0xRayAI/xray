/**
 * xray#1425 regression: the 11 orphan MCP servers + framework-help are pruned,
 * their registry entries are gone, every remaining registered .server.js
 * resolves to a source server, and the npm tarball no longer ships raw src/mcps/.
 * Red on base 635c2907, green on head.
 */

import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ServerConfigRegistry } from '../../mcps/config/server-config-registry.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

const PRUNED_FILES = [
  'src/mcps/auto-format.server.ts',
  'src/mcps/boot-orchestrator.server.ts',
  'src/mcps/estimation.server.ts',
  'src/mcps/framework-compliance-audit.server.ts',
  'src/mcps/framework-help.server.ts',
  'src/mcps/knowledge-skills/storyteller.server.ts',
  'src/mcps/lint.server.ts',
  'src/mcps/model-health-check.server.ts',
  'src/mcps/performance-analysis.server.ts',
  'src/mcps/processor-pipeline.server.ts',
  'src/mcps/security-scan.server.ts',
  'src/mcps/state-manager.server.ts',
];

const PRUNED_REGISTRY_NAMES = [
  'framework-help',
  'estimation-validator',
  'auto-format',
  'boot-orchestrator',
  'framework-compliance-audit',
  'lint',
  'performance-analysis',
  'security-scan',
  'state-manager',
  'processor-pipeline',
  'model-health-check',
];

describe('xray#1425 orphan MCP prune', () => {
  it('removes the 12 pruned server sources', () => {
    const left = PRUNED_FILES.filter((f) => existsSync(join(ROOT, f)));
    expect(left).toEqual([]);
  });

  it('removes the pruned servers from the default registry', () => {
    const registry = new ServerConfigRegistry();
    const left = PRUNED_REGISTRY_NAMES.filter((n) => registry.has(n));
    expect(left).toEqual([]);
  });

  it('every registered .server.js path maps to an existing server source', () => {
    const source = readFileSync(join(ROOT, 'src/mcps/config/server-config-registry.ts'), 'utf8');
    const refs = [...source.matchAll(/\$\{basePath\}\/([^`]+)\.js/g)].map((m) => m[1]).filter((rel) => !rel.includes("${"));
    expect(refs.length).toBeGreaterThan(0);
    const dangling = refs.filter((rel) => !existsSync(join(ROOT, 'src/mcps', rel + '.ts')));
    expect(dangling).toEqual([]);
  });

  it('does not list raw src/mcps/ in package.json files[]', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { files: string[] };
    expect(pkg.files).not.toContain('src/mcps/');
    expect(pkg.files).toContain('dist/');
  });

  it('drops the legacy boot-orchestrator.server.js fallback from init scripts', () => {
    for (const f of ['init.sh', '.opencode/init.sh']) {
      const text = readFileSync(join(ROOT, f), 'utf8');
      expect(text).not.toContain('dist/mcps/boot-orchestrator.server.js');
      expect(text).toContain('src/core/boot-orchestrator.ts');
    }
  });
});
