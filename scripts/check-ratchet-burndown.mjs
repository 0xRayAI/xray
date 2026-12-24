#!/usr/bin/env node
// Repo entry point for the Overlay 1 check-ratchet-burndown (#1464). The implementation lives in the
// tree-walker kit so fleets get the same gate with the kit.
await import('../grok-bot/templates/house/kits/tree-walker-kit/tools/check-ratchet-burndown.mjs');
