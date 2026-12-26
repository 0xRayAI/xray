/** Hermes pre-tool adapter. The bridge keeps its existing speak-module resolution. */
import { createHostPreToolGate } from '../hooks/host-pre-tool-gate.mjs';

export const evaluatePreToolGate = createHostPreToolGate('hermes');
