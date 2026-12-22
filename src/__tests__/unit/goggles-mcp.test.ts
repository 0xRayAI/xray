import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { holdPlane, look, lookCards, migrateLensSkills } from '../../integrations/hooks/goggles-pipeline.mjs';
import { TOOLS, dispatchTool } from '../../integrations/hooks/goggles-mcp.mjs';

const LAUNCHER = fileURLToPath(new URL('../../../scripts/mjs/run-goggles-mcp.mjs', import.meta.url));
const NINE = ['ground', 'routing', 'house', 'boot', 'governance', 'memory-recall', 'orchestration', 'processor', 'reporting'];

function tempRoot(): string {
  return mkdtempSync(join(tmpdir(), 'goggles-mcp-'));
}

afterEach(() => {
  delete process.env.GOGGLES_PLANES_PATH;
  delete process.env.GOGGLES_ORGAN_PATH;
});

describe('goggles MCP', () => {
  it('lists only look and status_lens', () => {
    expect(TOOLS.map((tool) => tool.name)).toEqual(['look', 'status_lens']);
    const copy = TOOLS.map((tool) => tool.description).join('\n');
    expect(copy).toMatch(/LENS\.md/);
    expect(copy).toMatch(/Entry and Exit/);
    expect(copy).not.toMatch(/Kind 0|quiet \(match\)/);
    expect(copy).not.toMatch(/Dynamo|Clearing|Repertoire/);
    expect(copy).not.toMatch(/memory-recall/);
    for (const name of NINE) expect(copy).not.toContain(name);
    const lookTool = TOOLS[0] as { inputSchema?: { properties?: { plane?: { enum?: string[]; description?: string } } } };
    expect(lookTool.inputSchema?.properties?.plane?.enum).toBeUndefined();
    expect(lookTool.inputSchema?.properties?.plane?.description).toMatch(/card/);
  });

  it('an extra argument is refused', async () => {
    const { payload, isError } = await dispatchTool('look', { outer: 'dichotomy', plane: 'routing' }, tempRoot());
    expect(isError).toBe(true);
    expect(payload.error.reason).toBe('Unknown argument.');
  });

  it('a worn name is not a card plane', async () => {
    const { payload, isError } = await dispatchTool('look', { plane: 'dichotomy' }, tempRoot());
    expect(isError).toBe(true);
    expect(payload.error.reason).toBe('Name one plane.');
  });

  it('card skills show the path on the card', async () => {
    const { payload, isError } = await dispatchTool('look', { plane: 'domain' }, tempRoot());
    expect(isError).toBe(false);
    expect(payload.content.skills).toBe('lens-gate, stamp-plate, record-map, station-card, memory-recall');
  });

  it('card planes come from the organ list', async () => {
    const root = tempRoot();
    const { payload, isError } = await dispatchTool('look', { plane: 'dev' }, root);
    expect(isError).toBe(false);
    expect(payload.content.plane).toBe('dev');
    const thing = await dispatchTool('look', { plane: 'lens-gate' }, root);
    expect(thing.isError).toBe(false);
    expect(thing.payload.content.card).toBe('lens-gate');
    const missed = await dispatchTool('look', { plane: 'not-a-card' }, root);
    expect(missed.isError).toBe(true);
    expect(missed.payload.error.reason).toBe('Name one plane.');
    rmSync(root, { recursive: true, force: true });
  });

  it('look returns the neighbor plates', async () => {
    const { payload, isError } = await dispatchTool('look', { plane: 'routing' }, tempRoot());
    expect(isError).toBe(false);
    expect(payload.content.card).toBe('routing');
    expect(payload.content.plates).toEqual(['orchestration', 'processor']);
  });

  it('a part of the current plate hops to that card', async () => {
    const root = tempRoot();
    const opened = await dispatchTool('look', { plane: 'stamp-plate' }, root);
    expect(opened.isError).toBe(false);
    expect(opened.payload.content.card).toBe('stamp-plate');
    // MCP look is a read and does not hold; a part hop starts from the card held by holdPlane.
    holdPlane(root, 'stamp-plate');
    const hop = await dispatchTool('look', { plane: 'looks through' }, root);
    expect(hop.isError).toBe(false);
    expect(hop.payload.content.card).toBe('lens-page');
    holdPlane(root, 'lens-page');
    await dispatchTool('look', { plane: 'stamp-plate' }, root);
    holdPlane(root, 'stamp-plate');
    const back = await dispatchTool('look', { plane: 'points-at' }, root);
    expect(back.isError).toBe(false);
    expect(back.payload.content.card).toBe('stamp-plate');
    expect(look(['looks', 'through'], root).text).toContain('Card: lens-page');
    expect(look(['dev', 'integration'], root).text).toBe('Name one plane.');
    rmSync(root, { recursive: true, force: true });
  });

  it('synthesis names its plate', async () => {
    const { payload, isError } = await dispatchTool('look', { plane: 'synthesis' }, tempRoot());
    expect(isError).toBe(false);
    expect(payload.content.card).toBe('synthesis');
    expect(payload.content.plate).toBe('docs-site/docs/plates/synthesis.md');
    expect(payload.content.entry).toContain('a gate, a turn, or a finished todo');
    expect(payload.content.exit).toContain('due or not due');
    expect(payload.content.stamp).toBe('');
  });

  it('a card with no plate names the stamp skill', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'goggles-mcp-unplated-'));
    const table = JSON.parse(readFileSync(fileURLToPath(new URL('../../integrations/hooks/goggles-planes.json', import.meta.url)), 'utf8'));
    table.unplated = { file: 'src/core/config-paths.ts' };
    const planes = join(dir, 'planes.json');
    writeFileSync(planes, JSON.stringify(table));
    process.env.GOGGLES_PLANES_PATH = planes;
    try {
      const { payload, isError } = await dispatchTool('look', { plane: 'unplated' }, tempRoot());
      expect(isError).toBe(false);
      expect(payload.content.card).toBe('unplated');
      expect(payload.content.stamp).toContain('.agents/skills/stamp-plate/SKILL.md');
      expect(payload.content.stamp).toContain('one plate for this card');
      expect(existsSync(fileURLToPath(new URL('../../../docs-site/docs/plates/unplated.md', import.meta.url)))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('an empty look returns the current card', async () => {
    const { payload, isError } = await dispatchTool('look', {}, tempRoot());
    expect(isError).toBe(false);
    expect(payload.mode).toBe('card');
    expect(payload.content.plane).toBe('dev');
    expect(payload.content.entry).toContain('package.json');
    expect(payload.content.exit).toContain('this repo');
  });

  it('dev is the card for this checkout', async () => {
    const root = tempRoot();
    // An xray checkout fixture carries the files its dev card lists, so a read reports no drift.
    for (const dir of ['src', 'grok-bot', 'docs-site']) mkdirSync(join(root, dir), { recursive: true });
    for (const file of ['grok-bot/OP-PROC.md', 'AGENTS.md', 'package.json', 'README.md']) {
      writeFileSync(join(root, file), file === 'package.json' ? JSON.stringify({ name: '0xray' }) + '\n' : 'x\n');
    }
    const { payload, isError } = await dispatchTool('look', { plane: 'dev' }, root);
    expect(isError).toBe(false);
    expect(payload.mode).toBe('card');
    const card = payload.content;
    expect(card.plane).toBe('dev');
    expect(card.digest).toBe('This checkout.');
    expect(card.files).toEqual(['src', 'grok-bot', 'docs-site', 'AGENTS.md', 'package.json', 'README.md']);
    expect(card.entry).toBe('package.json, src, and grok-bot/OP-PROC.md.');
    expect(card.exit).toBe('A change that stays in this repo.');
    expect(card.setup).toBe('You are in this repo.');
    expect(card.teardown).toBe('Leave other repos alone.');
    expect(card.skills).toBe('orchestrator, researcher, project-analysis, git-workflow, tech-writer');
    expect(card.notes).toEqual([]);
    expect(JSON.stringify(card)).not.toContain('The reading is');
    expect(JSON.stringify(card)).not.toContain('n/a');
    expect(JSON.stringify(card)).not.toContain('Sleeve:');
  });

  it('integration returns the stored card', async () => {
    const organ = lookCards(['integration'])[0];
    const { payload } = await dispatchTool('look', { plane: 'integration' }, tempRoot());
    const card = payload.content;
    expect(card.entry).toBe(organ.entry);
    expect(card.entry).toBe('The hook, the dispatch, or the bridge this file sits on.');
    expect(card.exit).toBe('The next call. Stop there.');
    expect(card.notes.join('\n')).not.toContain('Empty:');
    expect(card.notes.join('\n')).not.toContain('Holds.');
  });

  it('a dev look keeps every file on the card', async () => {
    const { payload, isError } = await dispatchTool('look', { plane: 'dev' }, tempRoot());
    expect(isError).toBe(false);
    expect(payload.mode).toBe('card');
    expect(payload.content.files).toContain('src');
    expect(payload.content.files).toContain('README.md');
    expect(payload.content.setup).toBe('You are in this repo.');
  });

  it('a plate path is not a card plane', async () => {
    const { payload, isError } = await dispatchTool(
      'look',
      { plane: 'docs-site/docs/plates/routing.md' },
      tempRoot(),
    );
    expect(isError).toBe(true);
    expect(payload.error.code).toBe('invalid_args');
    expect(payload.mode).not.toBe('card');
  });

  it('a plane name returns that view', async () => {
    const root = tempRoot();
    const { payload, isError } = await dispatchTool('look', { plane: 'integration' }, root);
    expect(isError).toBe(false);
    expect(payload.mode).toBe('card');
    expect(payload.content.plane).toBe('integration');
    expect(payload.content.files).toContain('src/nucleus');
    expect(payload.content.files).toContain('src/integrations');
    // MCP look is a read: it returns the card and writes no LENS.md.
    expect(payload.content.entry).toBe('The hook, the dispatch, or the bridge this file sits on.');
    expect(payload.content.exit).toBe('The next call. Stop there.');
    expect(existsSync(join(root, '.xray', 'state', 'LENS.md'))).toBe(false);
    rmSync(root, { recursive: true, force: true });
  });

  it('an unknown argument is refused', async () => {
    const { payload, isError } = await dispatchTool('look', { outer: 'outer' }, tempRoot());
    expect(isError).toBe(true);
    expect(payload.error.reason).toBe('Unknown argument.');
  });

  it('status_lens says whether the organ is worn', async () => {
    const root = tempRoot();
    try {
      const missing = await dispatchTool('status_lens', {}, root);
      expect(missing.isError).toBe(false);
      expect(missing.payload.organ).toBe('worn');
      expect(missing.payload.stamps).toBeUndefined();
      expect(missing.payload.lensPath).toBe('.xray/state/LENS.md');
      expect(JSON.stringify(missing.payload)).not.toContain('nine');
      expect(JSON.stringify(missing.payload)).not.toContain('memory-recall');
      expect(JSON.stringify(missing.payload)).not.toContain('Kind 0');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('prefixed tool names still hit the same two tools', async () => {
    const { payload, isError } = await dispatchTool('goggles__look', { plane: 'integration' }, tempRoot());
    expect(isError).toBe(false);
    expect(payload.mode).toBe('card');
    expect(payload.content.plane).toBe('integration');
    const status = await dispatchTool('goggles__status_lens', { extra: true }, tempRoot());
    expect(status.isError).toBe(true);
    expect(status.payload.error.code).toBe('invalid_args');
  });

  it('LENS Skills stay equal to the look card after migrate', () => {
    const root = tempRoot();
    try {
      writeFileSync(join(root, 'package.json'), `${JSON.stringify({ name: 'acme' })}\n`);
      writeFileSync(join(root, 'foundry.json'), `${JSON.stringify({ plant: 'mill' })}\n`);
      const card = lookCards(['dev'], root)[0];
      // lookCards is a read, so the stored card is written by the hold path before migrate.
      holdPlane(root, 'dev');
      migrateLensSkills(root);
      const lens = readFileSync(join(root, '.xray', 'state', 'LENS.md'), 'utf8');
      const skills = (lens.match(/^Skills: (.+)$/m) || [])[1] || '';
      expect(skills).toBe(card.skills);
      expect(skills).toBe('mill, inspect');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('a named consumer look ignores an inherited checkout root', async () => {
    const root = tempRoot();
    const repo = fileURLToPath(new URL('../../..', import.meta.url));
    try {
      writeFileSync(join(root, 'package.json'), `${JSON.stringify({ name: 'acme' })}\n`);
      const card = await stdioLook(LAUNCHER, root, repo);
      expect(card.files).toEqual(['.']);
      expect(card.entry).toBe('package.json and the project root.');
      expect(card.files).not.toContain('grok-bot');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('the launcher speaks look and status_lens on stdio', async () => {
    const root = tempRoot();
    try {
      const listed = await stdioTools(LAUNCHER, root);
      expect(listed).toEqual(['look', 'status_lens']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('a symlinked server still speaks', async () => {
    const root = tempRoot();
    const link = join(root, 'goggles-mcp.mjs');
    try {
      symlinkSync(fileURLToPath(new URL('../../integrations/hooks/goggles-mcp.mjs', import.meta.url)), link);
      const listed = await stdioTools(link, root);
      expect(listed).toEqual(['look', 'status_lens']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

function stdioLook(script: string, cwd: string, inheritedRoot: string): Promise<{ files: string[]; entry: string }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, [script], {
      cwd,
      env: { ...process.env, GOGGLES_ROOT: inheritedRoot, GOGGLES_PLANES_PATH: join(inheritedRoot, 'dist/integrations/hooks/goggles-planes.json') },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    let asked = false;
    let settled = false;
    let timer: ReturnType<typeof setTimeout>;
    const finish = (error: Error | null, card?: { files: string[]; entry: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      proc.kill();
      if (error) reject(error);
      else resolve(card ?? { files: [], entry: '' });
    };
    timer = setTimeout(() => {
      finish(new Error(`stdio timeout: ${out.slice(0, 400)} ${err.slice(0, 200)}`));
    }, 8000);
    proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'consumer-look', version: '0' } } })}\n`);
    proc.stdout.on('data', (chunk) => {
      out += chunk.toString();
      const lines = out.split('\n').filter((line) => line.trim().startsWith('{'));
      if (!asked && lines.some((line) => line.includes('"id":1') || line.includes('"id": 1'))) {
        asked = true;
        proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
        proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'look', arguments: { plane: 'dev' } } })}\n`);
      }
      const answered = lines.find((line) => line.includes('"id":2') || line.includes('"id": 2'));
      if (!answered) return;
      try {
        const message = JSON.parse(answered);
        const text = message.result?.content?.[0]?.text ?? '';
        const payload = JSON.parse(text);
        finish(null, { files: payload.content.files, entry: payload.content.entry });
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)));
      }
    });
    proc.stderr.on('data', (chunk) => {
      err += chunk.toString();
    });
    proc.on('error', (error) => finish(error));
    proc.on('exit', () => {
      if (!settled) finish(new Error(`stdio closed: ${out.slice(0, 400)} ${err.slice(0, 200)}`));
    });
  });
}

function stdioTools(script: string, cwd: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, [script], {
      cwd,
      env: { ...process.env, GOGGLES_ROOT: cwd, GOGGLES_PLANES_PATH: '' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    let asked = false;
    let settled = false;
    let timer: ReturnType<typeof setTimeout>;
    const finish = (error: Error | null, names?: string[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(names ?? []);
    };
    timer = setTimeout(() => {
      proc.kill();
      finish(new Error(`stdio timeout: ${out.slice(0, 400)} ${err.slice(0, 200)}`));
    }, 8000);
    proc.stdout.on('data', (chunk) => {
      out += chunk.toString();
      const lines = out.split('\n').filter((line) => line.trim().startsWith('{'));
      if (!lines.some((line) => line.includes('serverInfo'))) return;
      if (!asked) {
        asked = true;
        proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
        proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`);
      }
      if (!lines.some((line) => line.includes('"id":2') || line.includes('"id": 2'))) return;
      const listed = lines.find((line) => line.includes('status_lens'));
      if (!listed) return;
      try {
        const message = JSON.parse(listed);
        finish(null, message.result.tools.map((tool: { name: string }) => tool.name));
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)));
      }
      proc.kill();
    });
    proc.stderr.on('data', (chunk) => {
      err += chunk.toString();
    });
    proc.on('exit', (code) => {
      finish(new Error(`launcher exited ${code} before tools/list: ${err.slice(0, 300)} ${out.slice(0, 200)}`));
    });
    proc.stdin.write(`${JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'goggles-mcp-test', version: '0' },
      },
    })}\n`);
  });
}

describe('goggles MCP look is a read (#1424)', () => {
  it('MCP look writes no LENS.md or goggles-plane.json', async () => {
    const root = tempRoot();
    const state = join(root, '.xray', 'state');
    try {
      const boot = await dispatchTool('look', { plane: 'boot' }, root);
      expect(boot.isError).toBe(false);
      expect(boot.payload.content.card).toBe('boot');
      const empty = await dispatchTool('look', {}, root);
      expect(empty.isError).toBe(false);
      expect(existsSync(join(state, 'LENS.md'))).toBe(false);
      expect(existsSync(join(state, 'goggles-plane.json'))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('MCP look on a consumer repo serves no xray-internal card', async () => {
    const root = tempRoot();
    try {
      writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'acme', version: '1.0.0' }) + '\n');
      for (const name of ['routing', 'bifrost', 'station-card']) {
        const res = await dispatchTool('look', { plane: name }, root);
        expect(res.isError, name).toBe(true);
        expect(res.payload.error.reason, name).toBe('Name one plane.');
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
