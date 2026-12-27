#!/usr/bin/env node
// Compatibility shim: delegates to scripts/foundry/reconcile-version.mjs (the bumper).
// Doc/version stamping lives in scripts/foundry/version-manager.mjs.
export * from "../foundry/reconcile-version.mjs";
import { millMain } from "./foundry-shim.mjs";
millMain(import.meta.url, "reconcile-version.mjs");
