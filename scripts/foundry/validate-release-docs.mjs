#!/usr/bin/env node
/**
 * validate-release-docs.mjs — Blocking guard for release doc freshness.
 *
 * Ensures README, AGENTS, SKILLS, llms.txt, CHANGELOG, Docusaurus headers, and
 * required guides match package.json version and mill law before tag/publish.
 *
 * Usage:
 *   npx @0xray/foundry docs-check
 *   npx @0xray/foundry docs-check --json
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  buildDocsHeader,
  DOCS_SITE_HEADER_FILES,
  getFrameworkCounts,
  getReleaseArtifactPaths,
  patchRefStripRelPaths,
} from './version-manager.mjs';
import { isXrayExoRepo, resolveMillRoot } from './mill-root.mjs';

const STANDARD_HEADER_RE =
  /\*{0,2}\d+\.\d+\*{0,2}\s*—\s*a suit that survives the context window/;

/** Patch stamps belong in CHANGELOG, not kernel headers. */
function kernelLineHasPatchStamp(content) {
  return /^\*\*v?\d+\.\d+\.\d+\*\*/m.test(content);
}

/**
 * Present-tense cut pins. Keep: package.json, CHANGELOG, stamped JSON,
 * features-since headings. The check set is the stamper set: shipped guides
 * and shipped OP-PROC, including the mill-gate skill. Seat memory is not in it.
 */
const PRESENT_TENSE_PATCH_RE =
  /This cut is|Do not republish \d+\.\d+\.\d+|0xray@\d+\.\d+\.\d+|npm is \*\*\d+\.\d+\.\d+\*\*|Product \*\*\d+\.\d+\.\d+\*\* is on npm/;

const NO_PRESENT_TENSE_PATCH = patchRefStripRelPaths();

function presentTensePatchPinErrors(content) {
  if (PRESENT_TENSE_PATCH_RE.test(content)) {
    return ['present-tense patch pin — keep versions in package.json + CHANGELOG + stamped JSON only'];
  }
  return [];
}

/** Guides that must exist and reference the current release (body or header). */
const REQUIRED_GUIDES = [
  'docs-site/docs/guides/features-since-3.1.md',
  'docs-site/docs/guides/features-json.md',
  'docs-site/docs/guides/memory-routing.md',
  'docs-site/docs/guides/aside-context.md',
  'docs-site/docs/guides/repertoire.md',
  'docs-site/docs/guides/station-vs-repertoire.md',
  'docs-site/docs/guides/integrations.md',
  'docs-site/docs/guides/consumer-migration.md',
  'docs-site/docs/mcp/README.md',
  'docs-site/docs/agents/README.md',
];

function millLawLagErrors(content) {
  const errors = [];
  if (/Syncs \*\*45 framework skills\*\*/.test(content) || /syncs all 45 skills/i.test(content)) {
    errors.push('lags mill law: default plant is mill+inspect, not 45-skill sync');
  }
  if (/SKILLS\.md \+ 45 skills → platform skill directories/.test(content)) {
    errors.push('lags mill law: postinstall must not sync 45 skills as default plant');
  }
  return errors;
}

/** Opt-out is features.json, not package-absence. */
function repertoireOptOutErrors(content) {
  const errors = [];
  if (/\(no @0xray\/repertoire\)/.test(content)) {
    errors.push('opt-out must not teach package-absence (no @0xray/repertoire)');
  }
  if (/memory_routing stays off/.test(content)) {
    errors.push('opt-out must not teach memory_routing stays off on npm install');
  }
  return errors;
}

function millPlantMentionErrors(content) {
  if (!content.includes('mill') || !content.includes('inspect')) {
    return ['missing mill+inspect plant'];
  }
  return [];
}

const ROOT_DOC_CHECKS = [
  {
    rel: 'README.md',
    validate: (content, _version, _counts, header) => {
      const errors = [];
      if (!content.includes(header) && !STANDARD_HEADER_RE.test(content)) {
        errors.push(`missing kernel header (expected substring: ${header})`);
      }
      if (kernelLineHasPatchStamp(content)) {
        errors.push('kernel header must be era (major.minor), not a patch stamp');
      }
      if (!content.includes('survive the context window') && !content.includes('survives the context window')) {
        errors.push('missing context-window / exo kernel copy');
      }
      if (!content.includes('SKILLS.md')) {
        errors.push('missing SKILLS.md reference in postinstall/docs section');
      }
      if (!content.includes('install-bridges') && !content.includes('installAllBridges')) {
        errors.push('missing install-bridges / installAllBridges reference');
      }
      if (!content.includes('llms.txt')) {
        errors.push('missing llms.txt agent-map reference');
      }
      if (!content.includes('shopPlant') && !content.includes('shop-extract')) {
        errors.push('missing shop plant / shopPlant');
      }
      errors.push(...millPlantMentionErrors(content));
      errors.push(...millLawLagErrors(content));
      return errors;
    },
  },
  {
    rel: 'AGENTS.md',
    validate: (content, _version) => {
      const errors = [];
      if (kernelLineHasPatchStamp(content)) {
        errors.push('kernel header must be era (major.minor), not a patch stamp');
      }
      if (!content.includes('survive the context window') && !content.includes('survives the context window') && !content.includes('Exo, not catalog')) {
        errors.push('missing exo / context-window kernel copy');
      }
      if (!content.includes('aside-context.md') && !content.includes('AsideContext')) {
        errors.push('missing AsideContext documentation reference');
      }
      if (!content.includes('SKILLS.md')) {
        errors.push('missing SKILLS.md link');
      }
      if (!content.includes('llms.txt')) {
        errors.push('missing llms.txt agent-map reference');
      }
      errors.push(...millPlantMentionErrors(content));
      errors.push(...millLawLagErrors(content));
      return errors;
    },
  },
  {
    rel: 'AGENTS-consumer.md',
    validate: (content) => {
      const errors = [];
      if (kernelLineHasPatchStamp(content)) {
        errors.push('kernel header must be era (major.minor), not a patch stamp');
      }
      if (!content.includes('survive the context window') && !content.includes('survives the context window')) {
        errors.push('consumer header missing context-window kernel copy');
      }
      if (!content.includes('SKILLS.md')) {
        errors.push('missing SKILLS.md in postinstall section');
      }
      if (!content.includes('AsideContext')) {
        errors.push('missing AsideContext section');
      }
      if (!content.includes('shopPlant') && !content.includes('shop-extract')) {
        errors.push('missing shop plant / shopPlant');
      }
      errors.push(...millPlantMentionErrors(content));
      errors.push(...millLawLagErrors(content));
      return errors;
    },
  },
  {
    rel: 'SKILLS.md',
    validate: (content, _version, counts) => {
      const errors = [];
      if (kernelLineHasPatchStamp(content)) {
        errors.push('kernel header must be era (major.minor), not a patch stamp');
      }
      if (!content.includes(`**${counts.skills} skills**`)) {
        errors.push(`skill count stale (expected **${counts.skills} skills**)`);
      }
      errors.push(...millPlantMentionErrors(content));
      errors.push(...millLawLagErrors(content));
      return errors;
    },
  },
  {
    rel: 'llms.txt',
    validate: (content) => {
      const errors = [];
      if (kernelLineHasPatchStamp(content)) {
        errors.push('kernel header must be era (major.minor), not a patch stamp');
      }
      if (!content.includes('mill') || !content.includes('inspect')) {
        errors.push('missing mill+inspect plant');
      }
      if (!content.includes('shopPlant') && !content.includes('shop-extract')) {
        errors.push('missing hangar / shopPlant coexistence');
      }
      if (!content.includes('69')) {
        errors.push('missing Codex 69');
      }
      if (!content.includes('xray-governance') || !content.includes('xray-orchestrator')) {
        errors.push('missing 7 MCP agent map');
      }
      if (!content.toLowerCase().includes('costume')) {
        errors.push('missing no-costume-dump law');
      }
      if (/^## Complete catalog/m.test(content) || content.includes('`api-design` · `architect-tools`')) {
        errors.push('llms.txt must not costume-dump the 45-skill catalog');
      }
      errors.push(...millLawLagErrors(content));
      return errors;
    },
  },
];

function readFile(rootDir, rel) {
  const full = path.join(rootDir, rel);
  if (!fs.existsSync(full)) return null;
  return fs.readFileSync(full, 'utf-8');
}

function getPackageVersion(rootDir) {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf-8'));
  return pkg.version;
}

function getCodexTermCount(rootDir) {
  const codexPath = path.join(rootDir, '.xray/codex.json');
  if (!fs.existsSync(codexPath)) return null;
  const codex = JSON.parse(fs.readFileSync(codexPath, 'utf-8'));
  return Object.keys(codex.terms || {}).length;
}

function versionSectionBody(content, version) {
  const lines = String(content).split('\n');
  const heading = `## [${version}]`;
  const start = lines.findIndex((line) => line.startsWith(heading));
  if (start === -1) return null;
  const rest = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    if (lines[i].startsWith('## [')) break;
    rest.push(lines[i]);
  }
  return rest.join('\n');
}

function sectionHasBullet(body) {
  return /^[ \t]*[-*][ \t]+\S/m.test(body);
}

function validateChangelog(content, version) {
  const errors = [];
  const headings = [...content.matchAll(/^## \[([^\]]+)\]/gm)].map((m) => m[1]);
  if (headings.length === 0) {
    errors.push('no version sections found');
    return errors;
  }
  if (headings[0] === 'Unreleased') {
    if (headings[1] !== version) {
      errors.push(`after [Unreleased], expected [${version}], found [${headings[1] || 'none'}]`);
    }
  } else if (headings[0] !== version) {
    errors.push(`top CHANGELOG entry is [${headings[0]}], expected [${version}] or [Unreleased]`);
  }
  if (!content.includes(`## [${version}]`)) {
    errors.push(`missing ## [${version}] section`);
  }
  const body = versionSectionBody(content, version);
  if (body !== null && !sectionHasBullet(body)) {
    errors.push(`## [${version}] has no bullets`);
  }
  return errors;
}

function validateStandardHeader(content, expectedHeader, label) {
  if (!content.includes(expectedHeader) && !STANDARD_HEADER_RE.test(content)) {
    return [`${label}: missing kernel header (expected substring: ${expectedHeader})`];
  }
  return [];
}

function validateDocusaurusTagline(content) {
  const errors = [];
  if (!content.includes('survive the context window') && !content.includes('survives the context window')) {
    errors.push('docusaurus.config.ts tagline missing context-window kernel copy');
  }
  return errors;
}

/**
 * @param {string} [rootDir]
 * @returns {{ ok: boolean; version: string; counts: object; errors: string[]; warnings: string[]; mode?: 'full'|'light' }}
 */

const AGENT_FLEET_VERSION_LABEL_RE =
  /Agent Fleet[^\n]{0,80}\bv\d+\b|\bv\d+\b[^\n]{0,60}Agent Fleet/i;

const STALE_PACKAGE_PIN_RE = /(?:^|[\s'`(])(?:0xray@\d+\.\d+\.\d+|@0xray\/grok-bot@\d+\.\d+\.\d+)/;

const KERNEL_ERA_RE =
  /(?:0xRay\s+)?\*{0,2}(\d+)\.(\d+)\*{0,2}\s*—\s*a suit that survives the context window/;

const DIRECTORY_HUB = 'https://x.ai/bot/sQlUhHdAgu8tNh1pOQoE4';
/** npm package descriptions are capped at 300 characters. */
const LISTING_DESCRIPTION_LIMIT = 300;

function walkFiles(rootDir, relDir, predicate) {
  const start = path.join(rootDir, relDir);
  const out = [];
  if (!fs.existsSync(start)) return out;
  const stack = [start];
  while (stack.length) {
    const dir = stack.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === 'archive' || entry.name === 'build' || entry.name === '.docusaurus') continue;
        stack.push(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const rel = path.relative(rootDir, full).split(path.sep).join('/');
      if (predicate(rel, entry.name)) out.push(rel);
    }
  }
  return out.sort();
}

function templateVersionLabelErrors(content) {
  if (AGENT_FLEET_VERSION_LABEL_RE.test(content)) {
    return ['Agent Fleet template version label (v12/v13) is not allowed'];
  }
  return [];
}

function stalePackagePinErrors(content) {
  if (STALE_PACKAGE_PIN_RE.test(content)) {
    return ['stale hardcoded package pin — install commands must use @latest'];
  }
  return [];
}

function installLatestErrors(content, packages) {
  const errors = [];
  for (const pkg of packages) {
    const escaped = pkg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const installRe = new RegExp('npm install\\s+' + escaped + '(?:@(\\S+))?', 'g');
    let saw = false;
    let sawLatest = false;
    for (const m of content.matchAll(installRe)) {
      saw = true;
      if (m[1] === 'latest') sawLatest = true;
      else if (m[1] && /^\d/.test(m[1])) {
        errors.push('install pin ' + pkg + '@' + m[1] + ' — use ' + pkg + '@latest');
      }
    }
    if (saw && !sawLatest) {
      errors.push('install command for ' + pkg + ' must use @latest');
    }
    if (!saw && pkg === '0xray' && !content.includes('0xray@latest')) {
      errors.push('missing 0xray@latest install command');
    }
  }
  return errors;
}

function changelogHeadingCounts(content) {
  return [...content.matchAll(/^## \[([^\]]*)\]/gm)].map((m) => m[1]);
}

function validateChangelogStrict(content, version, label) {
  const errors = validateChangelog(content, version).map((e) => label + ': ' + e);
  const headings = changelogHeadingCounts(content);
  if (headings.filter((h) => h === version).length > 1) {
    errors.push(label + ': duplicate ## [' + version + '] heading');
  }
  if (headings.some((h) => h.trim() === '')) {
    errors.push(label + ': empty version header');
  }
  return errors;
}

function listYmlAgents(rootDir) {
  const dir = path.join(rootDir, 'src/opencode/agents');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.yml')).map((f) => f.slice(0, -4)).sort();
}

function listedAgents(content) {
  const parts = content.split('## Available agents');
  if (parts.length < 2) return null;
  const body = parts[1].split('\n## ')[0];
  return [...body.matchAll(/\|\s*`@([^`]+)`\s*\|/g)].map((m) => m[1]).sort();
}

function agentInventoryErrors(rootDir) {
  const errors = [];
  const content = readFile(rootDir, 'AGENTS.md');
  if (!content) return ['AGENTS.md: file missing'];
  const shipped = listYmlAgents(rootDir);
  const listed = listedAgents(content);
  if (!listed) {
    errors.push('AGENTS.md: missing Available agents inventory');
    return errors;
  }
  const heading = content.match(/## Available agents \((\d+) YML surfaces\)/);
  if (!heading) {
    errors.push('AGENTS.md: missing Available agents (N YML surfaces) heading');
  } else if (Number(heading[1]) !== shipped.length) {
    errors.push('AGENTS.md: heading says ' + heading[1] + ' YML surfaces, shipped src/opencode/agents has ' + shipped.length);
  }
  const missing = shipped.filter((name) => !listed.includes(name));
  const skillNames = new Set(skillDirs(rootDir, 'src/skills'));
  const extra = listed.filter((name) => !shipped.includes(name) && !skillNames.has(name));
  if (missing.length) errors.push('AGENTS.md: inventory missing shipped agents: ' + missing.join(', '));
  if (extra.length) errors.push('AGENTS.md: inventory lists agents that are not shipped: ' + extra.join(', '));
  return errors;
}

function skillDirs(rootDir, rel) {
  const dir = path.join(rootDir, rel);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => fs.existsSync(path.join(dir, name, 'SKILL.md'))).sort();
}

function skillInventoryErrors(rootDir) {
  const errors = [];
  const skills = skillDirs(rootDir, 'src/skills');
  const catalog = readFile(rootDir, 'SKILLS.md');
  if (!catalog) errors.push('SKILLS.md: file missing');
  else {
    const missing = skills.filter((name) => !catalog.includes('`' + name + '`'));
    if (missing.length) errors.push('SKILLS.md: inventory missing shipped skills: ' + missing.join(', '));
  }
  const grokCatalog = readFile(rootDir, 'grok-bot/SKILLS.md');
  if (grokCatalog) {
    const linked = [...grokCatalog.matchAll(/skills\/([^/\s)]+)\/SKILL\.md/g)].map((m) => m[1]);
    const grokSkills = new Set(skillDirs(rootDir, 'grok-bot/skills'));
    for (const name of linked) {
      if (!grokSkills.has(name)) errors.push('grok-bot/SKILLS.md: links missing skill ' + name);
    }
    const mentioned = [...grokCatalog.matchAll(/`skills\/([^`/]+)\/`/g)].map((m) => m[1]);
    for (const name of mentioned) {
      if (!grokSkills.has(name)) errors.push('grok-bot/SKILLS.md: names missing skill ' + name);
    }
  }
  return errors;
}

function skillFrontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  return m ? m[1] : '';
}

function deadSkillMcpErrors(rootDir) {
  const errors = [];
  for (const name of skillDirs(rootDir, 'src/skills')) {
    const rel = 'src/skills/' + name + '/SKILL.md';
    const fm = skillFrontmatter(readFile(rootDir, rel) || '');
    if (!/^mcp:/m.test(fm)) continue;
    const paths = [...fm.matchAll(/node_modules\/0xray\/dist\/mcps\/([^\]\s]+)\.js/g)];
    if (paths.length === 0) {
      errors.push(rel + ': mcp: frontmatter does not name a server file');
      continue;
    }
    for (const m of paths) {
      const src = path.join(rootDir, 'src', 'mcps', m[1] + '.ts');
      if (!fs.existsSync(src)) {
        errors.push(rel + ': mcp: frontmatter points at deleted server ' + m[1]);
      }
    }
  }
  return errors;
}

function validateDocusaurusTaglineEra(content, version) {
  const errors = validateDocusaurusTagline(content);
  const era = version.split('.').slice(0, 2).join('.');
  const expected = '0xRay ' + era;
  const m = content.match(/tagline:\s*['"]0xRay\s+(\d+\.\d+)/);
  if (!m) errors.push('docusaurus.config.ts: tagline missing ' + expected);
  else if (m[1] !== era) errors.push('docusaurus.config.ts: tagline era is 0xRay ' + m[1] + ', expected ' + expected);
  return errors;
}

function isDocsWalkExcluded(rel, name) {
  if (rel.includes('/archive/') || rel.startsWith('docs-site/docs/archive/')) return true;
  if (name.startsWith('CHANGELOG')) return true;
  if (name.startsWith('features-since-')) return true;
  return false;
}

function staleEraBannerErrors(content, era, rel) {
  const errors = [];
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].replace(/`[^`]*`/g, ' ');
    const m = line.match(KERNEL_ERA_RE);
    if (!m) continue;
    const found = m[1] + '.' + m[2];
    if (found !== era) {
      errors.push(rel + ':' + (i + 1) + ': stale era banner ' + found + ', expected ' + era);
    }
  }
  return errors;
}

function docsSiteBannerErrors(rootDir, era) {
  const errors = [];
  const files = walkFiles(rootDir, 'docs-site', (rel, name) => {
    if (!/\.mdx?$/.test(name)) return false;
    return !isDocsWalkExcluded(rel, name);
  });
  for (const rel of files) {
    const content = readFile(rootDir, rel);
    if (!content) continue;
    errors.push(...staleEraBannerErrors(content, era, rel));
  }
  return errors;
}

function templateSurfaceErrors(rootDir, era) {
  const errors = [];
  const files = walkFiles(rootDir, 'grok-bot/templates', () => true);
  for (const rel of files) {
    let content;
    try {
      content = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    } catch {
      continue;
    }
    if (content.includes('\0')) continue;
    for (const e of templateVersionLabelErrors(content)) errors.push(rel + ': ' + e);
    for (const e of stalePackagePinErrors(content)) errors.push(rel + ': ' + e);
    errors.push(...staleEraBannerErrors(content, era, rel));
  }
  return errors;
}

function directoryListingErrors(rootDir) {
  const errors = [];
  const readme = readFile(rootDir, 'grok-bot/README.md');
  if (!readme) errors.push('grok-bot/README.md: file missing');
  else {
    if (!readme.includes(DIRECTORY_HUB)) {
      errors.push('grok-bot/README.md: missing live Agent Fleet hub ' + DIRECTORY_HUB);
    }
    for (const e of templateVersionLabelErrors(readme)) errors.push('grok-bot/README.md: ' + e);
  }
  const pkgPath = path.join(rootDir, 'grok-bot/package.json');
  if (!fs.existsSync(pkgPath)) errors.push('grok-bot/package.json: file missing');
  else {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const desc = typeof pkg.description === 'string' ? pkg.description : '';
    if (!desc.trim()) errors.push('grok-bot/package.json: directory description missing');
    if (desc.length > LISTING_DESCRIPTION_LIMIT) {
      errors.push('grok-bot/package.json: description is ' + desc.length + ' chars, limit ' + LISTING_DESCRIPTION_LIMIT);
    }
    for (const e of templateVersionLabelErrors(desc)) errors.push('grok-bot/package.json: ' + e);
  }
  return errors;
}

function readmeSurfaceErrors(rootDir) {
  const errors = [];
  const rootReadme = readFile(rootDir, 'README.md');
  if (rootReadme) {
    for (const e of installLatestErrors(rootReadme, ['0xray'])) errors.push('README.md: ' + e);
    for (const e of stalePackagePinErrors(rootReadme)) errors.push('README.md: ' + e);
    for (const e of templateVersionLabelErrors(rootReadme)) errors.push('README.md: ' + e);
  }
  const grokReadme = readFile(rootDir, 'grok-bot/README.md');
  if (!grokReadme) errors.push('grok-bot/README.md: file missing');
  else {
    for (const e of installLatestErrors(grokReadme, ['0xray', '@0xray/grok-bot'])) {
      errors.push('grok-bot/README.md: ' + e);
    }
    for (const e of stalePackagePinErrors(grokReadme)) errors.push('grok-bot/README.md: ' + e);
    for (const e of templateVersionLabelErrors(grokReadme)) errors.push('grok-bot/README.md: ' + e);
  }
  return errors;
}


function brokenLinkModeErrors(content) {
  const errors = [];
  for (const key of ['onBrokenLinks', 'onBrokenMarkdownLinks']) {
    const m = content.match(new RegExp(key + ":\\s*'([^']+)'"));
    if (!m) errors.push('docs-site/docusaurus.config.ts: missing ' + key);
    else if (m[1] !== 'throw') {
      errors.push('docs-site/docusaurus.config.ts: ' + key + " is '" + m[1] + "', expected 'throw'");
    }
  }
  return errors;
}

function sevenSurfaceErrors(rootDir, version) {
  const errors = [];
  const era = version.split('.').slice(0, 2).join('.');
  errors.push(...readmeSurfaceErrors(rootDir));

  const grokChangelog = readFile(rootDir, 'grok-bot/CHANGELOG.md');
  const grokPkgPath = path.join(rootDir, 'grok-bot/package.json');
  if (!grokChangelog) errors.push('grok-bot/CHANGELOG.md: file missing');
  else if (!fs.existsSync(grokPkgPath)) errors.push('grok-bot/package.json: file missing');
  else {
    const grokVersion = JSON.parse(fs.readFileSync(grokPkgPath, 'utf8')).version;
    errors.push(...validateChangelogStrict(grokChangelog, grokVersion, 'grok-bot/CHANGELOG.md'));
  }
  const changelog = readFile(rootDir, 'CHANGELOG.md');
  if (changelog) {
    const headings = changelogHeadingCounts(changelog);
    if (headings.filter((h) => h === version).length > 1) {
      errors.push('CHANGELOG.md: duplicate ## [' + version + '] heading');
    }
    if (headings.some((h) => h.trim() === '')) errors.push('CHANGELOG.md: empty version header');
  }

  errors.push(...agentInventoryErrors(rootDir));
  errors.push(...skillInventoryErrors(rootDir));
  errors.push(...deadSkillMcpErrors(rootDir));
  errors.push(...docsSiteBannerErrors(rootDir, era));
  errors.push(...templateSurfaceErrors(rootDir, era));
  errors.push(...directoryListingErrors(rootDir));
  return errors;
}

export function validateReleaseDocs(rootDir = resolveMillRoot()) {
  const errors = [];
  const warnings = [];
  const version = getPackageVersion(rootDir);
  const counts = getFrameworkCounts(rootDir);
  const expectedHeader = buildDocsHeader(counts, version);
  const codexTerms = getCodexTermCount(rootDir);
  const full = isXrayExoRepo(rootDir);

  if (codexTerms !== null && counts.codexTerms && codexTerms !== counts.codexTerms) {
    warnings.push(`codex.json has ${codexTerms} terms (counts.codexTerms is ${counts.codexTerms})`);
  }

  const changelog = readFile(rootDir, 'CHANGELOG.md');
  if (!changelog) {
    if (full) {
      errors.push('CHANGELOG.md missing');
    } else {
      warnings.push('CHANGELOG.md missing (light mill)');
    }
  } else {
    errors.push(...validateChangelog(changelog, version).map((e) => `CHANGELOG.md: ${e}`));
  }

  if (!full) {
    return {
      ok: errors.length === 0,
      version,
      counts,
      errors,
      warnings,
      mode: 'light',
    };
  }

  for (const check of ROOT_DOC_CHECKS) {
    const content = readFile(rootDir, check.rel);
    if (!content) {
      errors.push(`${check.rel}: file missing`);
      continue;
    }
    const relErrors = check.validate(content, version, counts, expectedHeader);
    for (const e of relErrors) {
      errors.push(`${check.rel}: ${e}`);
    }
  }

  for (const rel of DOCS_SITE_HEADER_FILES) {
    const content = readFile(rootDir, rel);
    if (!content) {
      errors.push(`${rel}: file missing`);
      continue;
    }
    errors.push(...validateStandardHeader(content, expectedHeader, rel));
    if (kernelLineHasPatchStamp(content)) {
      errors.push(`${rel}: kernel header must be era (major.minor), not a patch stamp`);
    }
  }

  for (const rel of REQUIRED_GUIDES) {
    const content = readFile(rootDir, rel);
    if (!content) {
      errors.push(`${rel}: required guide missing`);
      continue;
    }
    if (content.trim().length < 200) {
      errors.push(`${rel}: guide too short — likely stub`);
    }
  }

  for (const rel of NO_PRESENT_TENSE_PATCH) {
    const content = readFile(rootDir, rel);
    if (!content) {
      errors.push(`${rel}: file missing`);
      continue;
    }
    for (const e of presentTensePatchPinErrors(content)) {
      errors.push(`${rel}: ${e}`);
    }
  }

  const stationVs = readFile(rootDir, 'docs-site/docs/guides/station-vs-repertoire.md');
  if (stationVs) {
    for (const e of repertoireOptOutErrors(stationVs)) {
      errors.push(`docs-site/docs/guides/station-vs-repertoire.md: ${e}`);
    }
  }

  const docusaurus = readFile(rootDir, 'docs-site/docusaurus.config.ts');
  if (!docusaurus) {
    errors.push('docs-site/docusaurus.config.ts: missing');
  } else {
    errors.push(...validateDocusaurusTaglineEra(docusaurus, version));
    errors.push(...brokenLinkModeErrors(docusaurus));
  }

  errors.push(...sevenSurfaceErrors(rootDir, version));
  for (const rel of getReleaseArtifactPaths(rootDir)) {
    if (!fs.existsSync(path.join(rootDir, rel))) {
      errors.push(`release artifact path missing: ${rel}`);
    }
  }

  return {
    ok: errors.length === 0,
    version,
    counts,
    errors,
    warnings,
    mode: 'full',
  };
}

function main() {
  const jsonOut = process.argv.includes('--json');
  const result = validateReleaseDocs();

  if (!jsonOut) {
    console.log('\n╔════════════════════════════════════════════════════════╗');
    console.log('║        📚 Release Docs Validation                      ║');
    console.log('╚════════════════════════════════════════════════════════╝');
    console.log(`\n📌 package.json version: v${result.version}`);
    console.log(
      `📊 counts: ${result.counts.agents} agents · ${result.counts.skills} skills · ${result.counts.mcps} MCP servers\n`,
    );
  }

  if (result.warnings.length > 0 && !jsonOut) {
    console.log('⚠️  Warnings:');
    for (const w of result.warnings) console.log(`   - ${w}`);
    console.log();
  }

  if (!result.ok) {
    if (jsonOut) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.error('❌ Release docs validation FAILED:\n');
      for (const e of result.errors) console.error(`   • ${e}`);
      console.error('\nFix the docs in the branch. On this repo the stamper runs only from scripts/foundry/release.mjs, and that command publishes. A docs fix does not publish. Stop.');
      console.error('Re-check with: npx @0xray/foundry docs-check\n');
    }
    process.exit(1);
  }

  if (jsonOut) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log('✅ Release docs validation passed\n');
  }
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main();
}