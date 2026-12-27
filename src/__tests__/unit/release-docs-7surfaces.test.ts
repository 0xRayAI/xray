import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { validateReleaseDocs } from '../../../scripts/foundry/validate-release-docs.mjs';
import { stampDocusaurusTagline } from '../../../scripts/foundry/version-manager.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const temps: string[] = [];

function snapshot(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'release-docs-7-'));
  temps.push(dir);
  const listed = execFileSync('git', ['ls-files', '-z'], { cwd: root });
  for (const rel of listed.toString('utf8').split('\0').filter(Boolean)) {
    const src = path.join(root, rel);
    if (!existsSync(src)) continue;
    const dest = path.join(dir, rel);
    mkdirSync(path.dirname(dest), { recursive: true });
    cpSync(src, dest);
  }
  return dir;
}

function edit(dir: string, rel: string, fn: (text: string) => string) {
  const full = path.join(dir, rel);
  writeFileSync(full, fn(readFileSync(full, 'utf8')));
}

afterEach(() => {
  while (temps.length) {
    const dir = temps.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

const TICK = String.fromCharCode(96);

describe('7-surface release doc gate', () => {
  it('passes on the clean tree', () => {
    const result = validateReleaseDocs(root);
    expect(result.errors, result.errors.join('\n')).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('surface 1: fails when grok-bot README drops @latest or pins a patch', () => {
    const dir = snapshot();
    edit(dir, 'grok-bot/README.md', (text) => text.replaceAll('@latest', ''));
    const dropped = validateReleaseDocs(dir);
    expect(dropped.ok).toBe(false);
    expect(dropped.errors.join('\n')).toMatch(/grok-bot\/README\.md: install command/);

    const pinned = snapshot();
    edit(pinned, 'README.md', (text) => text.replace('0xray@latest', '0xray@4.2.5'));
    const result = validateReleaseDocs(pinned);
    expect(result.ok).toBe(false);
    expect(result.errors.join('\n')).toMatch(/README\.md: .*pin/);
  });

  it('surface 2: fails when grok-bot CHANGELOG lacks the package heading', () => {
    const dir = snapshot();
    const version = JSON.parse(readFileSync(path.join(dir, 'grok-bot/package.json'), 'utf8')).version;
    edit(dir, 'grok-bot/CHANGELOG.md', (text) => text.replace('## [' + version + ']', '## [0.0.0]'));
    const result = validateReleaseDocs(dir);
    expect(result.ok).toBe(false);
    expect(result.errors.join('\n')).toMatch(/grok-bot\/CHANGELOG\.md/);
  });

  it('surface 2: fails on a duplicate current CHANGELOG heading', () => {
    const dir = snapshot();
    const version = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).version;
    edit(dir, 'CHANGELOG.md', (text) => text + '\n## [' + version + '] - 2026-12-27\n\n- duplicate\n');
    const result = validateReleaseDocs(dir);
    expect(result.ok).toBe(false);
    expect(result.errors.join('\n')).toMatch(/duplicate ## \[/);
  });

  it('surface 3: fails when AGENTS.md drops a shipped YML agent', () => {
    const dir = snapshot();
    const row = '| ' + TICK + '@architect' + TICK + ' |';
    edit(dir, 'AGENTS.md', (text) => text.replace(row, '| ' + TICK + '@not-shipped-agent' + TICK + ' |'));
    const result = validateReleaseDocs(dir);
    expect(result.ok).toBe(false);
    expect(result.errors.join('\n')).toMatch(/AGENTS\.md: inventory missing shipped agents: architect/);
  });

  it('surface 4: fails when skill mcp frontmatter points at a deleted server', () => {
    const dir = snapshot();
    edit(dir, 'src/skills/enforcer/SKILL.md', (text) =>
      text.replace('dist/mcps/enforcer-tools.server.js', 'dist/mcps/deleted-server.server.js'),
    );
    const result = validateReleaseDocs(dir);
    expect(result.ok).toBe(false);
    expect(result.errors.join('\n')).toMatch(/deleted server deleted-server\.server/);
  });

  it('surface 4: fails when SKILLS.md drops a shipped skill name', () => {
    const dir = snapshot();
    const token = TICK + 'enforcer' + TICK;
    edit(dir, 'SKILLS.md', (text) => text.replaceAll(token, TICK + 'enforcer-removed' + TICK));
    const result = validateReleaseDocs(dir);
    expect(result.ok).toBe(false);
    expect(result.errors.join('\n')).toMatch(/SKILLS\.md: inventory missing shipped skills: enforcer/);
  });

  it('surface 5: fails on a stale 0xRay 4.0 Docusaurus tagline', () => {
    const dir = snapshot();
    edit(dir, 'docs-site/docusaurus.config.ts', (text) => text.replace(/0xRay \d+\.\d+/, '0xRay 4.0'));
    const result = validateReleaseDocs(dir);
    expect(result.ok).toBe(false);
    expect(result.errors.join('\n')).toMatch(/tagline era is 0xRay 4\.0/);
  });

  it('surface 5: fails when broken-link handling is not throw', () => {
    const dir = snapshot();
    edit(dir, 'docs-site/docusaurus.config.ts', (text) => text.replace("onBrokenLinks: 'throw'", "onBrokenLinks: 'warn'"));
    const result = validateReleaseDocs(dir);
    expect(result.ok).toBe(false);
    expect(result.errors.join('\n')).toMatch(/onBrokenLinks/);
  });

  it('surface 6: fails on a template package pin', () => {
    const dir = snapshot();
    const rel = 'grok-bot/templates/house/fleet/WAKE-ROUTINE.md';
    edit(dir, rel, (text) => text.replaceAll('@0xray/grok-bot@latest', '@0xray/grok-bot@0.1.30'));
    const result = validateReleaseDocs(dir);
    expect(result.ok).toBe(false);
    expect(result.errors.join('\n')).toMatch(/grok-bot\/templates\/.*stale hardcoded package pin/);
  });

  it('surface 6: fails on an Agent Fleet template version label', () => {
    const dir = snapshot();
    const rel = 'grok-bot/templates/house/HOUSE.md';
    edit(dir, rel, (text) => text + '\nAgent Fleet template v13\n');
    const result = validateReleaseDocs(dir);
    expect(result.ok).toBe(false);
    expect(result.errors.join('\n')).toMatch(/Agent Fleet template version label/);
  });

  it('surface 7: fails when the directory listing drops the live hub URL', () => {
    const dir = snapshot();
    edit(dir, 'grok-bot/README.md', (text) => text.replaceAll('https://x.ai/bot/sQlUhHdAgu8tNh1pOQoE4', 'https://example.invalid/bot'));
    const result = validateReleaseDocs(dir);
    expect(result.ok).toBe(false);
    expect(result.errors.join('\n')).toMatch(/missing live Agent Fleet hub/);
  });


  it('surface 5: ignores an inline backticked era example but fails a real stale header', () => {
    const dir = snapshot();
    const rel = 'docs-site/docs/architecture/v4-foundry.md';
    const example = 'Kernel headers are era (' + TICK + '**4.2** — a suit that survives the context window' + TICK + ').';
    edit(dir, rel, (text) => text + '\n' + example + '\n');
    const ignored = validateReleaseDocs(dir);
    expect(ignored.errors.join('\n')).not.toMatch(/stale era banner/);
    expect(ignored.ok).toBe(true);

    const stale = snapshot();
    edit(stale, rel, (text) => text + '\n**4.2** — a suit that survives the context window\n');
    const result = validateReleaseDocs(stale);
    expect(result.ok).toBe(false);
    expect(result.errors.join('\n')).toMatch(/stale era banner 4\.2/);
  });

  it('version-manager stamps the Docusaurus tagline era', () => {
    const dir = snapshot();
    const changed = stampDocusaurusTagline(dir, '6.0.0');
    expect(changed).toBe(true);
    const text = readFileSync(path.join(dir, 'docs-site/docusaurus.config.ts'), 'utf8');
    expect(text).toContain("tagline: '0xRay 6.0 —");
    expect(text).not.toContain('0xRay 5.0');
  });

  it('node reconcile shim still delegates to the foundry bumper', () => {
    const shim = readFileSync(path.join(root, 'scripts/node/reconcile-version.mjs'), 'utf8');
    expect(shim).toContain('../foundry/reconcile-version.mjs');
    const workflow = readFileSync(path.join(root, '.github/workflows/enforce-version-compliance.yml'), 'utf8');
    expect(workflow).toContain('src/__tests__/unit/fleet-setup-listing.test.ts');
    expect(workflow).toContain('src/__tests__/unit/release-docs-7surfaces.test.ts');
  });
});
