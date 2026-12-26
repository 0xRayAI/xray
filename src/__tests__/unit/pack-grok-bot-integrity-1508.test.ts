import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseNpmPackJson } from '../../../scripts/foundry/assert-packed-dist-cli.mjs';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');

type Reference = { spec: string; commonjs: boolean };

function relativeReferences(file: string): Reference[] {
  const source = readFileSync(path.join(repoRoot, file), 'utf8');
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const refs: Reference[] = [];
  const requireNames = new Set(['require']);

  const add = (node: ts.Node | undefined, commonjs: boolean): void => {
    if (!node) return;
    if (ts.isStringLiteralLike(node)) {
      const spec = node.text;
      if (spec === '.' || spec === '..' || spec.startsWith('./') || spec.startsWith('../')) {
        refs.push({ spec, commonjs });
      }
    }
  };

  const findRequireAliases = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ts.isCallExpression(node.initializer)
    ) {
      const callee = node.initializer.expression;
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? callee.name.text
          : '';
      if (name === 'createRequire') requireNames.add(node.name.text);
    }
    ts.forEachChild(node, findRequireAliases);
  };
  findRequireAliases(sf);

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      add(node.moduleSpecifier, false);
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        add(node.arguments[0], false);
      } else if (ts.isIdentifier(callee) && requireNames.has(callee.text)) {
        add(node.arguments[0], true);
      } else if (
        ts.isPropertyAccessExpression(callee) &&
        callee.name.text === 'resolve' &&
        ts.isIdentifier(callee.expression) &&
        requireNames.has(callee.expression.text)
      ) {
        add(node.arguments[0], true);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return refs;
}

function resolvesInPack(packed: Set<string>, file: string, ref: Reference): boolean {
  const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), ref.spec));
  const candidates = [target];
  if (ref.commonjs) {
    candidates.push(
      target + '.js',
      target + '.json',
      target + '.cjs',
      target + '.node',
      path.posix.join(target, 'index.js'),
      path.posix.join(target, 'index.json'),
      path.posix.join(target, 'index.cjs'),
    );
  }
  return candidates.some((candidate) => packed.has(candidate));
}

describe('root 0xray tarball grok-bot integrity (#1508)', () => {
  let listed: string[];
  let packed: Set<string>;

  beforeAll(() => {
    const out = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 16 * 1024 * 1024,
    });
    listed = parseNpmPackJson(out);
    packed = new Set(listed);
  }, 120000);

  it('leaves the grok-bot CLI and libraries to standalone @0xray/grok-bot', () => {
    expect(listed).not.toContain('grok-bot/bin/grok-bot.js');
    expect(
      listed.filter((file) => file.startsWith('grok-bot/bin/') || file.startsWith('grok-bot/lib/')),
    ).toEqual([]);

    const standalone = JSON.parse(readFileSync(path.join(repoRoot, 'grok-bot/package.json'), 'utf8')) as {
      name: string;
      type?: string;
      bin: Record<string, string>;
      files: string[];
    };
    expect(standalone.name).toBe('@0xray/grok-bot');
    expect(standalone.type).not.toBe('module');
    expect(standalone.bin['grok-bot']).toBe('bin/grok-bot.js');
    expect(standalone.files).toEqual(expect.arrayContaining(['bin', 'lib']));
  });

  it('resolves every relative import of each shipped grok-bot module within the tarball', () => {
    const modules = listed.filter(
      (file) => file.startsWith('grok-bot/') && /\.(cjs|mjs|js)$/.test(file),
    );
    expect(modules.length).toBeGreaterThan(0);
    const missing: string[] = [];
    for (const file of modules) {
      for (const ref of relativeReferences(file)) {
        if (!resolvesInPack(packed, file, ref)) missing.push(file + ' -> ' + ref.spec);
      }
    }
    expect(missing).toEqual([]);
  });

  it('keeps the house templates, skills, and pins needed by upskill and disciplines', () => {
    for (const file of [
      'grok-bot/skills/0xray-exo-merkle-discipline/SKILL.md',
      'grok-bot/skills/station/SKILL.md',
      'grok-bot/skills/survive-compact/SKILL.md',
      'grok-bot/skills/seat-label/SKILL.md',
      'grok-bot/templates/house/exo/suit.json',
      'grok-bot/templates/house/exo/suit-gate.mjs',
      'grok-bot/templates/house/kits/tree-walker-kit/tools/single-writer-ratchet.mjs',
      'disciplines/0xray-exo-merkle-discipline/discipline.json',
      'scripts/node/upskill.cjs',
      'scripts/node/upskill-pins.json',
    ]) {
      expect(listed).toContain(file);
    }
  });
});
