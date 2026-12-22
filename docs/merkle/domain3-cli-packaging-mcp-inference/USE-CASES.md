# Domain 3 Cockburn Use Cases — CLI, Packaging & Live MCP/Inference

| UC ID | Title | Primary Actor | Main Success Scenario | Cited Rules |
|---|---|---|---|---|
| `UC-D3-01` | Invoke CLI with invalid command/args | Developer / Agent | CLI prints concise Commander error and exits with non-zero code (no raw stack trace). | `R-D3-01` |
| `UC-D3-02` | Execute CLI helper scripts safely | Developer / Agent | `validateScriptPath` enforces `packageRoot + sep` boundary and `runNodeScript` uses `execFileSync`. | `R-D3-02` |
| `UC-D3-03` | Run `0xray archive-logs --dry-run` | Developer / Git hook | Command previews archivable logs and makes zero filesystem modifications. | `R-D3-03` |
| `UC-D3-04` | Run `0xray health`, `doctor`, `validate`, `witness` | Developer / CI | Commands accurately report health, exit non-zero on required failures, and suggest valid `npx 0xray` actions. | `R-D3-04`, `R-D3-05` |
| `UC-D3-05` | Launch MCP server via `0xray mcp <server>` | Grok / OpenCode / Hermes | Launcher spawns server, handles `error`, forwards signals, and exits non-zero on signal/failure. | `R-D3-06` |
| `UC-D3-06` | List & install community MCPs via `0xray mcp-list/install` | Consumer developer | CLI locates `registry.json` via `packageRoot` regardless of `cwd` and clones via `execFileSync('git', ...)`. | `R-D3-02`, `R-D3-07` |
| `UC-D3-07` | Build and pack `0xray` npm tarball | Release engineer | All `bin` targets exist and are executable; all `files[]` & `scripts` paths exist; `dependencies` has no unused packages; `prepack` validates every required asset. | `R-D3-08`, `R-D3-09`, `R-D3-10`, `R-D3-11`, `R-D3-12` |
| `UC-D3-08` | Import or run any `src/mcps/` server | Consumer / Test / Host | Programmatic import never crashes on missing `process.argv[1]`; stdio servers keep `stdout` pure JSON-RPC. | `R-D3-13` |
| `UC-D3-09` | Spawn child MCP via `McpConnection` / `ProcessSpawner` | `mcpClientManager` | Child MCP receives necessary `XRAY_*`/governance env vars and cleans up request timers on close/disconnect. | `R-D3-14`, `R-D3-18` |
| `UC-D3-10` | Run `governance.server.ts` over Streamable HTTP | Grok CLI / Remote client | HTTP server checks `x-api-key` in constant time, caps body & sessions, and cleanly closes `http.Server` + transports on `SIGINT`/`SIGTERM`. | `R-D3-15` |
| `UC-D3-11` | Wire host `.mcp.json` and CWD-proof launchers | Consumer / Seat setup | Host `.mcp.json` configs match active servers; `run-goggles-mcp.mjs` & `run-repertoire-mcp.mjs` resolve from script root and propagate signals. | `R-D3-16`, `R-D3-06` |
| `UC-D3-12` | Serve `POST /govern` and `POST /apply` on OpenClaw API server | OpenClaw Gateway | `/govern` stays read-only and never leaves `skipApply: true` stuck on `/apply`; request bodies are size-capped and rate limits enforced. | `R-D3-15`, `R-D3-17` |
| `UC-D3-13` | Invoke inference agent & capture git structural patterns | `InferenceCycle` | `invokeAgent` clears its 8s timeout on resolution; `semantic-patterns.ts` & `session-capture.ts` run `git` without shell interpolation. | `R-D3-18`, `R-D3-19` |
| `UC-D3-14` | Invoke external `0xray-integration` & solar witness client | External caller / CI | `governance-client.ts` caps JSON, aborts cleanly, and verifies Ed25519 receipts; `integration.ts` cleans up spawn timers and guards `main()`. | `R-D3-08`, `R-D3-18` |
| `UC-D3-15` | Run live house tools from checkout or `@0xray/grok-bot` tarball | Fleet seat / Wake watcher | `live-inbox`, `inbox-watch.sh`, `inbox-wake-stamp.sh`, `exit-gate.mjs`, and `kit-tools.cjs` validate env/args and resolve sibling files identically in repo and tarball. | `R-D3-20` |
