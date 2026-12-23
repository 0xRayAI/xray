---
title: Worn turn
sidebar_label: Worn turn
plate_type: pipeline
---

# Worn turn

The hook chain on a tool call. It does not replace pre-tool, delegation-gate, lens-gate, or routing. Shipped `inference_governance.enabled` is false (`xray/features.json:199-200`). This chain does not call `InferenceCycle` or Dynamo.

```
┌──────────────────────────────────────────────────────────────┐
│ INPUT LAYER                                                  │
│   ┌──────────────────────────────────────────────────────┐   │
│   │ tool name · command · written content · paths        │   │
│   └──────────────────────────┬───────────────────────────┘   │
└──────────────────────────────┼───────────────────────────────┘
                               v                                
┌──────────────────────────────┼───────────────────────────────┐
│ PROCESSING LAYER             v                               │
│   ┌────────────────────────────┐ ┌─────────────────────────┐ │
│   │ Cursor                     │ │ Grok                    │ │
│   │ empty input deny           │ │ evaluatePreToolGate     │ │
│   │ evaluatePreToolGate        │ │ 2+7 on top of 11+29     │ │
│   │ Codex 11 and 29 on writes  │ │ lensBeforeResearch      │ │
│   │ lensDecision               │ │ repertoireRoute         │ │
│   │ repertoireRoute            │ │ a thrown load denies    │ │
│   └─────────────┬──────────────┘ └────────────┬────────────┘ │
└─────────────────┼──────────────────────────────┼─────────────┘
                  v                              v              
┌─────────────────┼──────────────────────────────┼─────────────┐
│ OUTPUT LAYER    v                              v             │
│   ┌──────────────────────────────────────────────────────┐   │
│   │ allow or deny                                        │   │
│   │ a deny stops the hook                                │   │
│   └──────────────────────────────────────────────────────┘   │
└──────────────────────────────────────────────────────────────┘
```

Cursor (`src/integrations/cursor/hooks/pre-tool-use.js`) denies empty input (`:82-84`), then `evaluatePreToolGate` (`:99-107`) is the single Codex 11 and 29 check, then `lensDecision` (`:109-116`), then `repertoireRoute` (`:117`). That gate import is `src/integrations/cursor/hooks/cursor-hook-utils.js:21-23`, from `delegation-gate-runtime.mjs`. `cursorHookErrorPermission` allows only `EACCES` and denies every other error (`pre-tool-use.js:21-23`). `ERR_MODULE_NOT_FOUND` allows only the bootstrap build commands (`:29-32`). Any other load failure denies (`:157-164`).

Grok (`src/integrations/grok/hooks/pre-tool-use.js`) runs `evaluatePreToolGate` (`:81-97`), then Codex 2 and 7 on writes (`:99-104`), then `lensBeforeResearch` (`:107-113`), then `repertoireRoute` (`:115`). A thrown load denies (`:135-147`).

stamped · 0xray 4.2.1
