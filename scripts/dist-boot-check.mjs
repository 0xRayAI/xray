#!/usr/bin/env node
// Repo entry point for the Overlay 4 dist boot check (#1466). The implementation lives in the
// tree-walker kit so fleets get the same gate with the kit.
await import('../grok-bot/templates/house/kits/tree-walker-kit/tools/dist-boot-check.mjs');
