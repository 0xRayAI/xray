/**
 * xray#1432 regression: shipped skills carry no mcp: frontmatter pointing at a
 * deleted server, the skill-invocation / mcp-client / simulation / capabilities
 * surfaces no longer advertise the pruned framework-help and storyteller MCP
 * servers, and mcp-install no longer falls back to raw src/mcps/registry.json.
 * Red on base e7382575d1, green on head.
 */

import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SkillInvocationServer } from '../../mcps/knowledge-skills/skill-invocation.server.js';
import { getAllServerSimulations } from '../../mcps/simulation/server-simulations.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SKILLS = join(ROOT, 'src', 'skills');

const PRUNED_SERVERS = [
  'auto-format',
  'boot-orchestrator',
  'framework-compliance-audit',
  'lint',
  'model-health-check',
  'performance-analysis',
  'processor-pipeline',
  'security-scan',
  'state-manager',
];

function skillFiles(): string[] {
  return readdirSync(SKILLS)
    .filter((name) => existsSync(join(SKILLS, name, 'SKILL.md')))
    .map((name) => join(SKILLS, name, 'SKILL.md'));
}

function frontmatter(text: string): string {
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  return m ? m[1] : '';
}

describe('xray#1432 stale skill frontmatter and legacy mentions', () => {
  it('no shipped src/skills/*/SKILL.md points mcp: frontmatter at a pruned server', () => {
    const stale: string[] = [];
    for (const file of skillFiles()) {
      const fm = frontmatter(readFileSync(file, 'utf8'));
      for (const server of PRUNED_SERVERS) {
        if (fm.includes(`dist/mcps/${server}.server`)) stale.push(`${file.slice(ROOT.length + 1)} -> ${server}`);
      }
    }
    expect(stale).toEqual([]);
  });

  it('every mcp: frontmatter server path in shipped skills resolves to a source server', () => {
    const dangling: string[] = [];
    for (const file of skillFiles()) {
      const fm = frontmatter(readFileSync(file, 'utf8'));
      if (!/^mcp:/m.test(fm)) continue;
      for (const m of fm.matchAll(/node_modules\/0xray\/dist\/mcps\/([^\]\s]+)\.js/g)) {
        if (!existsSync(join(ROOT, 'src', 'mcps', m[1] + '.ts'))) dangling.push(`${file.slice(ROOT.length + 1)} -> ${m[1]}`);
      }
    }
    expect(dangling).toEqual([]);
  });

  it('skill-invocation no longer lists or dispatches framework-help or storyteller', async () => {
    const server: any = new SkillInvocationServer();
    const listed = await server.handlers['list-skills']({});
    const listedText = listed.content.map((c: { text: string }) => c.text).join('\n');
    expect(listedText).not.toMatch(/framework-help/);
    expect(listedText).not.toMatch(/storyteller/);
    expect(listedText).toContain('code-review');

    const toolNames = server.tools.map((t: { name: string }) => t.name);
    expect(toolNames).not.toContain('skill-storyteller');
    expect(server.handlers['skill-storyteller']).toBeUndefined();

    for (const skillName of ['framework-help', 'storyteller']) {
      const res = await server.handlers['invoke-skill']({ skillName, toolName: 'anything', args: {} });
      expect(res.isError).toBe(true);
      const text = res.content.map((c: { text: string }) => c.text).join('\n');
      expect(text).toContain('not found');
      const available = text.slice(text.indexOf('Available skills:'));
      expect(available).not.toMatch(/framework-help|storyteller/);
    }
  });

  it('mcp-client static tools and simulations drop framework-help', () => {
    const client = readFileSync(join(ROOT, 'src/mcps/mcp-client.ts'), 'utf8');
    expect(client).not.toContain("'framework-help'");
    expect(Object.keys(getAllServerSimulations())).not.toContain('framework-help');
  });

  it('capabilities help no longer points at the framework-help MCP server', () => {
    const cli = readFileSync(join(ROOT, 'src/cli/index.ts'), 'utf8');
    expect(cli).not.toContain('framework-help');
    expect(cli).not.toContain('xray_get_capabilities');
  });

  it('mcp-install has no raw src/mcps/registry.json fallback', () => {
    const src = readFileSync(join(ROOT, 'src/cli/commands/mcp-install.ts'), 'utf8');
    expect(src).not.toMatch(/"src",\s*"mcps",\s*"registry\.json"/);
    expect(src).toContain('join(packageRoot, "dist", "mcps", "registry.json")');
  });

  it('docs/PROCESSORS.md does not document processor-pipeline.server.ts as a live MCP server', () => {
    const doc = readFileSync(join(ROOT, 'docs/PROCESSORS.md'), 'utf8');
    const line = doc.split('\n').find((l) => l.includes('processor-pipeline.server.ts')) ?? '';
    expect(line).toMatch(/pruned|removed|no longer/);
  });
});
