# Domain 1 Cockburn Use Cases — Hooks, Station & Delegation Gate

Every choice in `tree.json` maps 1:1 to a Cockburn use case below with a main success scenario plus alternate and/or exception paths.

## C1 — Shared Hook Runtime & Wiring
- **UC-D1-01 (Station Boot, Heat & Compaction Preservation):**
  - *Main:* Hook boots/heats `.xray/state/STATION.md`, preserving durable lines and updating intent/plan/working state.
  - *Alt:* Existing station boot is fresh (`stationBootNeedsRefresh` false) — skip redundant write.
  - *Exc:* Unwritable state dir or corrupted markdown — fail safely without clobbering preserved lines.
- **UC-D1-02 (Pre-Tool Speak & Repertoire Routing):**
  - *Main:* `pre-tool-speak.mjs` runs `lensDecision` then `repertoireRoute`, emitting `additionalContext` only when Repertoire overrides the agent.
  - *Alt:* Repertoire matches without overriding the agent — stay quiet (`null`).
  - *Exc:* `thin-dispatch.js` not yet built — return `null` cleanly without crashing the hook.
- **UC-D1-03 (Shared Plates & Bridge Wiring SSOT):**
  - *Main:* `plates.cjs` serves as the single runtime reader delegated to by `src/memory-routing/plates.ts`, and `scripts/node/bridge-mcp-wiring.cjs` is the single SSOT for all host installers.
  - *Alt:* Consumer repo has no local plates dir — return empty/null cleanly.
  - *Exc:* `src/integrations/` carries checked-in `.pyc` bytecode, runtime logs, dead modules (`host-truth.mjs` with 0 prod callers), or 23 unused exports on `station-hook-runtime.cjs`.

## C2 — Goggles Lens & Hook Adjacent Flows
- **UC-D1-04 (Read-Only `look` / `lookCards` / MCP `answerLook`):**
  - *Main:* Caller invokes `look`, `lookCards`, or MCP `answerLook`/`status_lens` — returns card/plane text with zero disk writes.
  - *Alt:* CLI `isMain` runs `xray look <plane>` — explicitly opts into holding the plane.
  - *Exc:* Any read-only entrypoint writes `LENS.md` or `plane.json` or leaks xray internal cards/plates on a consumer repo.
- **UC-D1-05 (Adjacent Hook Lens Maintenance — `fillLensCard` / `maintainLens` / `lensBeforeResearch`):**
  - *Main:* Hook calls `lensBeforeResearch(root, toolName, spoken)` or `maintainLens(root)` — stays scoped to `root`'s own planes/cards and computes `liveDrift` against `projectRoot`.
  - *Alt:* Search targets one adjacent card — `lensBeforeResearch` switches held card and allows with card text.
  - *Exc:* `fillLensCard(root, id)` omits `root` when calling `isCardName(plane)`, allowing xray-internal card names to leak into a consumer repo's `LENS.md`.

## C3 — Host Hook Adapters & 5-Host Parity
- **UC-D1-06 (Grok & Cursor PreToolUse Fail-Closed & Input Validation):**
  - *Main:* Host receives tool event JSON on stdin, dynamically loads gate modules inside `try`, evaluates constitution + lens + repertoire, and emits valid JSON verdict.
  - *Alt:* Fresh checkout with missing `dist/` running exact bootstrap command (`npm run build`) — Cursor allows bootstrap build; `EACCES` workspace wrapper fails open safely.
  - *Exc:* Static top-level imports in `grok/hooks/pre-tool-use.js` crash before `try` when `dist/` is missing; empty/malformed stdin on Grok silently allows instead of denying; `extractFromEvent`/`extractToolContext`/`cursorToolContext` omit `toolInput.content` (singular).
- **UC-D1-07 (Installed OpenClaw & Hermes PreToolUse Self-Contained Resolution):**
  - *Main:* Installed host hook (`~/.openclaw/hooks/xray-pre-tool.mjs` or `~/.hermes/plugins/xray-hermes/bridge.mjs`) resolves `delegation-gate.js` and `pre-tool-speak.mjs` from resolved `0xray` package root and returns allow/block.
  - *Alt:* OpenClaw plugin SDK (`xray-pre-tool/index.js`) resolves `pre-tool-speak.mjs` via `xrayRoot`.
  - *Exc:* Hardcoded repo-relative `import('../../hooks/pre-tool-speak.mjs')` (OpenClaw runtime) and `import('../hooks/pre-tool-speak.mjs')` (Hermes bridge) throw `ERR_MODULE_NOT_FOUND` once installed to `~/.openclaw/` or `~/.hermes/`, fail-closing EVERY allowed tool call!
- **UC-D1-08 (Cross-Host Parity — OpenCode, PostToolUse & Host Truth):**
  - *Main:* All 5 blocking hosts enforce `evaluatePreToolGate` + `lensDecision` + `repertoireRoute`; `host-truth.mjs` accurately documents each host's registered hooks; duplicate helpers are eliminated.
  - *Alt:* OpenCode `tool.execute.before` throws `DELEGATION GATE:` error to block; Grok `post-tool-use.js` satisfies pending delegations.
  - *Exc:* Duplicate `isWriteTool`, duplicate `extractFromEvent`/`extractToolContext`, three separate OpenClaw PreToolUse adapters, redundant `isOrchestrateToolEvent || gateIsOrchestrateToolEvent`, and Codex 2/7 enforced only on Grok.

## C4 — Delegation Gate SSOT (`src/nucleus/delegation-gate.ts`)
- **UC-D1-09 (Constitution Gate — Codex 11/29/69 & Destructive Shell):**
  - *Main:* `evaluateConstitutionGate` inspects write content, write paths, and shell commands, blocking Codex 11 (`any`/`@ts-ignore`), Codex 29 (`eval()`), Codex 69 (new MCP/skill/handler surface), and destructive shell commands.
  - *Alt:* Modifying an *existing* MCP/skill/handler file is allowed by Codex 69 (`fs.existsSync(abs)` skips surface deny).
  - *Exc:* `CONSTITUTION_DESTRUCTIVE` fork-bomb regex `:()\s*\{\s*:\|&\s*\}\s*;:` has unescaped `()` and missing second `:`, failing to match `:(){ :|:& };:`, and `rm -fr /` / `rm -rf /*` bypasses `rm\s+-rf\s+/(?:\s|$)`.
- **UC-D1-10 (Cite-Before-Edit, Pattern Gate & Ceremony Gates):**
  - *Main:* Read tool records path via `rememberCiteRead`; subsequent write passes `citeWriteReason` and `patternWriteReason`; full ceremony enforces synthesis checkpoint, pending delegations, and spawn plan todo match.
  - *Alt:* Test files and non-implementation extensions skip pattern gate; `ceremony === 'lite'` skips synthesis and pending delegation gates while keeping constitution on.
  - *Exc:* Uncited implementation edit or unplanned subagent spawn under guided/strict temperament is denied with specific gate code.

## C5 — Work Freshness (Codex 70) & Suit Temperament
- **UC-D1-11 (Codex 70 Freshness Gate):**
  - *Main:* Session start snapshots git `behind` count against `origin/main` and worn vs published `0xray` version; `staleWriteReason` blocks edits when `behind > 0` or `worn < target`.
  - *Alt:* Edits to paths outside the repo or inside a temp directory within the repo are exempt.
  - *Exc:* Unreadable git/npm environment degrades gracefully without false stale blocks.
- **UC-D1-12 (Suit Temperament Profile Resolution):**
  - *Main:* `resolveSuitTemperament` maps missing profile to `guided`, explicit profile to itself, and `auto` via host table; sets `ceremony` (`lite` vs `full`) and spawn behavior (`warn` vs `deny`).
  - *Alt:* `frontier` host gets `lite` ceremony and soft spawn warning while constitution remains mandatory.
  - *Exc:* Unknown profile falls back safely to `guided`.

## C6 — Grok-Bot Suit, Seat Doctor, Exit Gate & Wake Paths
- **UC-D1-13 (Packed Exit Gate & Turn-Leave Verification):**
  - *Main:* Seat runs `exit-gate.mjs [--git] NOTES.md` from repo or `node_modules/0xray/house/live/tools/exit-gate.mjs`; checks unbacked defects, RACI via `packet-body.mjs`, open fix refs, and git residue via `work-freshness.mjs`.
  - *Alt:* `grok-bot` kit ships `lib/exit-gate.mjs` + `lib/packet-body.mjs` together.
  - *Exc:* Root `0xray` `package.json:229` ships `house/live/tools/exit-gate.mjs` WITHOUT `house/live/tools/packet-body.mjs`, causing immediate `ERR_MODULE_NOT_FOUND` when invoked from `node_modules/0xray/` (as `src/cli/commands/doctor.ts:74` does).
- **UC-D1-14 (Seat Doctor vs Validate Parity & Bridge Audit):**
  - *Main:* `seat-doctor.cjs` and `validate.ts` verify the worn suit plant and warn on cross-repo pinned `XRAY_ROOT` in host bridge configs.
  - *Alt:* Non-git folder skips Cursor hook installation cleanly (`HOOKS_SKIPPED_DETAIL`).
  - *Exc:* `seat-doctor.cjs` checks only `goggles-pipeline.mjs` (vs 26 paths in `validate.ts`) and `probeBridges` omits OpenClaw and OpenCode configs.
- **UC-D1-15 (Live-Inbox Fail-Closed Bulk Ack, Cloud-Line & OP-PROC SSOT):**
  - *Main:* `live-inbox` enforces fail-closed `--ack all` (requires `--handled` when work lines exist or inbox unreadable), refuses split cursors, and enriches `--turn` via `cloud_line.py`; `grok-bot/OP-PROC.md` + `house/OP-PROC.md` stay non-contradictory.
  - *Alt:* Single-id `--ack <id>` succeeds without `--handled`.
  - *Exc:* Root `package.json:230` ships `house/live/tools/live-inbox` without `cloud_line.py`, silently degrading `--turn` cloud-line enrichment when run from `node_modules/0xray/`.
