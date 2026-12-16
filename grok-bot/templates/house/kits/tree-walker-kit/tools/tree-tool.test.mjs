import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from './tree-tool.mjs';

function tree(over = {}) {
  return {
    meta: {},
    components: [{
      id: 'C', name: 'One', owner: 'a',
      choices: [{
        id: 'C1', rule: 'R-1', ruleText: 'A title is required.',
        usecases: { main: 'Add a titled item.', alt: ['Press Enter.'], exc: ['Empty title.'] },
        leaves: [{ id: 'L1', path: 'type title > Add', expected: 'rule: one item shows.', gap: null }],
        ...over.choice,
      }],
    }],
  };
}

test('a complete choice passes', () => {
  const issues = build(tree());
  assert.deepEqual(issues, []);
});

test('a choice with no exception path fails', () => {
  const t = tree();
  t.components[0].choices[0].usecases = { main: 'Add a titled item.', alt: [], exc: [] };
  const issues = build(t);
  assert.ok(issues.some((s) => s.includes('no alternate or exception')));
});

test('a walked leaf that does not cite a rule fails', () => {
  const t = tree();
  t.components[0].choices[0].leaves[0].expected = 'the screen shows one item';
  const issues = build(t);
  assert.ok(issues.some((s) => s.includes('does not cite a rule')));
});

test('an open rule gap may ask the owner', () => {
  const t = tree();
  const leaf = t.components[0].choices[0].leaves[0];
  leaf.expected = 'ASK OWNER: is there a max length?';
  leaf.gap = 'RULE-GAP';
  leaf.gapStatus = 'OPEN';
  assert.deepEqual(build(t), []);
});
