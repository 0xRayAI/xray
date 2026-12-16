import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const testFile = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../grok-bot/templates/house/kits/tree-walker-kit/tools/tree-tool.test.mjs',
);
const example = path.join(path.dirname(testFile), '../example/tree.json');
const tool = path.join(path.dirname(testFile), 'tree-tool.mjs');

describe('tree-tool check', () => {
  it('rejects a missing exception path and an expected value with no rule', () => {
    const result = spawnSync(process.execPath, ['--test', testFile], { encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(`${result.stdout}${result.stderr}`).toContain('fail 0');
  });

  it('accepts the example tree', () => {
    const out = execFileSync(process.execPath, [tool, 'check', example], { encoding: 'utf8' });
    expect(out).toContain('root ');
    expect(out).not.toContain('ISSUE');
  });
});
