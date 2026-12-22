# Domain 3 Rules — CLI, Packaging & Live MCP/Inference (`0xRayAI/xray` @ `2f1d687b`)

Derived from OP-PROC, `AGENTS.md`, `README.md`, `package.json` release contract, and Node/npm/MCP transport security invariants. Current code and tests are never a rule source.

| Rule ID | Rule Statement | Source |
|---|---|---|
| `R-D3-01` | CLI argument/command errors exit cleanly with non-zero exit code and concise message; never dump unhandled `CommanderError` stack traces. | CLI contract / UX |
| `R-D3-02` | CLI subprocess/script execution validates target containment with path-separator boundaries and uses argument arrays (`execFileSync`/`spawn`), never shell-interpolated `execSync`. | Security / OP-PROC |
| `R-D3-03` | Every `--dry-run` CLI flag is strictly side-effect-free and never mutates files, archives, or external state. | CLI contract |
| `R-D3-04` | Health/diagnostic CLI commands (`health`, `doctor`, `validate`) return non-zero exit code on unhealthy/failed required checks and print accurate `npx 0xray ...` remediation hints. | CLI contract / README |
| `R-D3-05` | Every exposed CLI command either performs its advertised behavior or is removed; silent no-op stubs (`"nothing written"`) contradict user-facing help. | OP-PROC / CLI contract |
| `R-D3-06` | CLI MCP subprocess launcher (`0xray mcp <server>`) handles spawn errors, propagates signals, and exits non-zero when killed by signal or non-zero child exit. | MCP / Node process contract |
| `R-D3-07` | Bundled CLI data assets (`registry.json`, hooks, scripts) resolve relative to `packageRoot` (`import.meta.url`), never `process.cwd()`. | Packaging / consumer contract |
| `R-D3-08` | Every `package.json` `bin` entry exists in built `dist/`, has a `#!/usr/bin/env node` shebang, executable mode (`chmod +x`), dynamic version, and an entry-point guard so importing the module never executes `main()`. | npm packaging contract |
| `R-D3-09` | Every `package.json` `files[]` entry and npm script target resolves to a real on-disk path (or build output); no dead paths or broken test commands. | Release contract / OP-PROC |
| `R-D3-10` | `package.json` `dependencies` contains only packages imported at runtime; unused runtime deps (and dead type shims) are pruned to minimize supply-chain surface. | Security / Slim |
| `R-D3-11` | `prepack` guard (`assert-packed-dist-cli.mjs`) verifies every required CLI bin, core MCP server, and bundled registry/tool asset in the packed tarball. | Release contract |
| `R-D3-12` | Packed CLI entrypoints in a tarball only ship with all local modules they require, or fail cleanly when invoked outside their owning sub-package. | Packaging contract |
| `R-D3-13` | Every MCP server module is safe to import programmatically without crashing when `process.argv[1]` is undefined, empty, or non-existent; stdio servers never write non-JSON-RPC text to `stdout`. | MCP stdio contract |
| `R-D3-14` | MCP `ProcessSpawner` passes required runtime/governance env vars (or explicit `config.env`) to spawned MCP children without silently stripping keys required for live operation. | MCP runtime contract |
| `R-D3-15` | HTTP MCP & integration servers (`governance.server.ts`, `openclaw/api-server.ts`) enforce constant-time API-key comparison, request body size caps, bounded session/rate-limit state, and clean `http.Server` shutdown on `SIGINT`/`SIGTERM`. | Security / HTTP hygiene |
| `R-D3-16` | Host `.mcp.json` bundles (root, Grok plugin, Hermes) match documented server wiring without missing or pruned server entries. | Host parity / OP-PROC |
| `R-D3-17` | Read-only governance endpoints (`POST /govern`) never poison shared singleton state (`InferenceCycle.getInstance`) for subsequent mutating endpoints (`POST /apply`), and vice versa. | Inference / Governance isolation |
| `R-D3-18` | Every async timeout (`setTimeout` in `Promise.race`, `fetch`, `spawn`) is cleared in `finally` / `close` / `error` handlers so timers never leak on success or spawn failure. | Node reliability |
| `R-D3-19` | Git invocations in `src/inference/` (`semantic-patterns.ts`, `session-capture.ts`) pass refs via `execFileSync('git', [...])` argument arrays, never shell-interpolated `execSync`. | Security / OP-PROC |
| `R-D3-20` | Live house tools (`house/live/tools/`) validate required env (`LIVE_URL`, `SEAT_KEYS_DIR`) with exit 2, enforce single-instance locks and input regexes, and resolve sibling modules identically in repo checkout and packed `@0xray/grok-bot` tarballs. | OP-PROC / House tools |
