#!/usr/bin/env node
// Repo entry point for the strict Merkle check (#1395). The implementation lives in the
// tree-walker kit so fleets get the same checker with the kit.
await import('../../grok-bot/templates/house/kits/tree-walker-kit/tools/merkle-tree-check.mjs');
