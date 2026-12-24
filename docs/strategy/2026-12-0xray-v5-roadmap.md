# 0xRay v5 Architecture & Execution Roadmap

- **Status:** Final v1.0 — Four-seat reconciled plan (Critic, Forge, Rivet [Security], Dynamo). Plan only; implementation PRs open sequentially below.
- **Baseline:** `0xRayAI/xray` `main` @ `ff509c2b43` (Dec 24, 2026) — all 5 foundational eXo PRs merged (`#1467`, `#1468`, `#1469`, `#1470`, `#1472`).
- **Release Gate:** **Do NOT cut `0xray@5.0.0` yet.** Integrate the roadmap, then Critic, Forge, and Arch1 wear, run, and validate it live end-to-end before any tag or publish.

---

## 1. Architectural Thesis — Decomposing the Monolith Around 3 Core Subsystems

### 1.1 Verified Baseline (`0xRayAI/xray` `main` @ `ff509c2b`)
- `src/` holds **131,922 non-test code LOC across 392 files** (including `.mjs/.js/.cjs` hook runtimes; **120,912 LOC / 349 files TS-only**).
- `scripts/layer-dag-allowlist.json` holds **7 circular import cycles** (`highWater.cycles = 7`): **5 are type-only artifacts** (`core` x2, `inference/execution` x1, `governance` x1, `postprocessor` x1) and **2 are real runtime cycles** (`nucleus` 5-file SCC, `session-cleanup-manager <-> session-monitor`). None cross the 3 core subsystems.
- `scripts/layer-dag-layers.json` currently maps only 7 prefixes (`src/types`, `config`, `utils`, `validation`, `state`, `cli`, `mcps`); Track C/D extends the layer map across all 3 core subsystems (including `src/integrations/governance` inside External Governance so `src/governance/` <-> `src/integrations/governance/` does not trigger false upward violations).
- Note on `check-layer-dag.mjs:121-124`: cycle edges are currently recorded *before* the `if (typeOnly) continue;` skip (contradicting the header comment at `:13`), and inline `import("./x.js").T` type queries match `DYNAMIC_IMPORT_RE`.

### 1.2 The 3 Core Subsystems (Canonical per `docs/packets/PACKAGE-SPLIT-PLUGINS.md`)
eXo is **not** a 4th subsystem — it is the **compiled verification & constitution spine** that governs all 3 subsystems, suits, and package splits:

| Core Subsystem | Current Source | Role in v5 |
|---|---|---|
| **1. Inference** | `src/inference/` (2,994 LOC) + `@0xray/repertoire` | Runs `InferenceCycle` against observed turns/traces; proposes promotions & rule refinements. |
| **2. External Governance** | `src/governance/` (1,625 LOC) + `src/integrations/governance/` (`governance-client.ts`, `types.ts`, `witness-receipt.ts`) + `src/nucleus/delegation-gate.ts` + `features-config.ts` + `src/enforcement/` (8,044 LOC) | Authoritative policy, approval, spend/security boundary, fail-closed enforcement, and optional Witness attestation (`POST /witness_with_solar` + `GET /.well-known/witness-keys.json` Ed25519 JWKS). |
| **3. Autonomous Engine** | `scoreAndRoute` / `src/nucleus/` (6,456 LOC) + `src/delegation/` (8,871 LOC) + `src/orchestrator/` (3,948 LOC) | Task routing, delegation, session lifecycle, and multi-agent execution loop. |

**External Dynamo / Witness boundary (`#1402`/`#1403` "Witness, Not Judge"):**
- The Dynamo client (`src/integrations/governance/`) stays inside External Governance in core; `blurrn-mcp`, `chrono-warp-drive`, and `light-capsule` remain outside v5 npm packages on separate infrastructure.
- Preserve `GOVERNANCE_ENDPOINT` + `WITNESS_ENDPOINT` overrides (zero `DYNAMO_*` vars needed for spawned MCP children per `#1455`; `DYNAMO_RECEIPT_KEY` stays server-only), unify/document the default origin alias (`PUBLIC_DYNAMO_SSOT` vs `DEFAULT_WITNESS_BASE_URL`), and keep signed witness receipts (`.xray/state/witness-{pr}-{headSha}.json`) as **optional, record-only attestations** downstream of green CI + Critic Strict PASS (never a blocking gate in CI or PR 6 Layer 2, so an external outage cannot block fleet merges).

**Package split (`docs/packets/PACKAGE-SPLIT-PLUGINS.md`):** `@0xray/bifrost`, `@0xray/house`, `@0xray/goggles`, `@0xray/hooks`, `@0xray/auth-xai` (optional), and `@0xray/chat` publish on the `5.0.0` train as peer packages around the 3 core subsystems (none imports `InferenceCycle`, `GovernanceClient`, or `scoreAndRoute` upward).

### 1.3 Disciplines Above Skills
- **Skill** = a single reusable task procedure (`SKILL.md`).
- **Discipline** = a higher-order, compiled operating model above Skills combining: (a) a short human-judgment Constitution, (b) machine-enforced CI/repo gates, (c) a receipt/proof contract, and (d) explicit seat ownership.
- **0xRay eXo Merkle Discipline** is **Discipline #1** (shipped as `grok-bot/skills/0xray-exo-merkle-discipline/SKILL.md` in `#1467`). Future Disciplines (Security/Rivet, Release/Publishing, Data/Migration) follow the same schema.

### 1.4 Host Surface Strategy — Grok-Primary, Thin TUI + Claude Adapter Seam
- **Primary ecosystem:** Grok Bot / fleet suits (`grok-bot/`, Bifrost, house templates).
- **Secondary hosts:** TUI harnesses (OpenCode, Hermes, Codex) + **Claude** (net-new `src/integrations` host adapter).
- **Rule:** Keep core engine + 3 subsystems + compiled eXo gates **host-agnostic** behind one thin, fail-closed `evaluatePreToolGate` adapter seam across all hosts, removing duplicated per-host gate shims (per-host pre-tool files are currently ~110–204 LOC each; `src/integrations/hooks/` is mostly shared) and closing every fail-open card in Track C.

---

## 2. Foundation Shipped (Done on `main` @ `ff509c2b`)
1. **PR 1 (`#1467`):** `0xray-exo-merkle-discipline` skill (`SKILL.md`).
2. **PR 2 (`#1468`, closes `#1395`):** `merkle-tree-check.mjs --strict` CLI + CI gate (`npm run check:merkle`).
3. **PR 3 (`#1469`, closes `#1464`):** Overlay 1 (`check:dag`, `check:burndown`, `check:writers`).
4. **PR 4 (`#1470`, closes `#1465`):** Overlays 2 & 3 (`check:ui-contracts` + 3 templates).
5. **PR 5 (`#1472`, closes `#1466`):** Overlays 4 & 5 (`check:dist-boot`, `test:exo-e2e`, `run-exo-e2e.mjs` zero-skip runner, migration & Playwright templates).

**Immediate hygiene & CI gaps (before Track A):**
- `#1471` (`jsxTagAt` TSX generic arrow `<T extends ...>` false positive in `check-ui-contracts.mjs`; fix PR `#1473` in review).
- `#1460` (`0xray mcp <server>` parent env forwarding at `src/cli/index.ts:1084`).
- **CI wiring gap:** `check:dist-boot` (and `test:exo-e2e` where a built dist exists) are not yet wired into `.github/workflows/mill-ci.yml:38-52` despite `SKILL.md:58`. Wire `check:dist-boot` into `mill-ci.yml`.
- **Quick cycle burn-down:** Drain the 5 trivial type-only cycles (`config-loader/features-config` inline type query at `features-config.ts:1024`, `context-loader/codex-parser`, `inference/execution`, `governance`, `postprocessor`) via type-leaf extraction -> drop `highWater.cycles` from `7` to `2` immediately.

---

## 3. Ordered v5 Execution Tracks

### Track A — PR 6: 4-Layer Mechanical Board & Reflection Enforcement (board-enforcement drop-in, Comment 5)
**Order: Layer 1 -> Layer 3 -> Layer 2 -> Layer 4.**
- **Layer 1 (Emitter — Fail-Closed Auth & Schema):**
  - `emit-board-beat.mjs` called automatically by every `check:*` gate and `run-exo-e2e.mjs`.
  - Auth strictly with `LIVE_URL` + `SEAT_KEYS_DIR/<seat>.key` (`Authorization: Bearer`), **never** `GH_TOKEN`/`ghs_` (`ghs_` is Builder-only at `server.mjs:4004`). Keep `seat` derived from Bearer key (`server.mjs:4017`).
  - Extend `ACT_KINDS` (`server.mjs:3362`) with `gate: ['pass', 'fail']` and strict `ACT_FIELDS` (optional `sha` matching `/^[0-9a-f]{7,40}$/`). **Never** add an unbounded `extra` field (preserves `ACT_BANNED`/`ACT_MAX_BODY` free-text hygiene at `:3366-3370`).
  - Negative tests required: seat key -> `202`, `ghs_` non-Builder -> `401`, seat mismatch -> `403`, `extra`/`body`/`text`/`message` -> `422`.
- **Layer 3 (`SEAT_WEBHOOKS` Wake-Only):**
  - Build on `inbox-queue.mjs:7` + `SEAT_WEBHOOKS` to wake seats on `PR_OPENED` / `CHANGES_REQUESTED` / `CI_RED` / `MERGED`. Strictly **wake-only** (never routes turns or votes).
  - Minimal routing payload only (`event, repo, pr, sha, line_id`) — **zero** PR body/comment/diff text (blocks prompt injection via webhook). Sign with HMAC-SHA256 or per-seat `key_env` Bearer; enforce HTTPS-only + SSRF denylist (no loopback/RFC1918/link-local). Woken seats treat payloads as untrusted and re-fetch authoritative state.
- **Layer 2 (CI Receipt Gate — ZERO Seat Keys in CI):**
  - Never store `SEAT_KEYS`, `INGEST_SECRET`, or `ARCHIVE_KEY` in GitHub Actions. Prefer running deterministic `check:*` gates directly in CI against PR `HEAD` (Bifrost beats = audit trail).
  - If CI also checks Bifrost receipts, add a dedicated read-only `GET /receipts?pr=owner/repo#N&sha=<head40>` returning only non-sensitive gate metadata (`seat, kind, action, tag, sha, t_ct, id`; zero `note`/inbox data), pinned to exact PR `HEAD` SHA, and **fail closed** (non-zero exit) on Bifrost unreachable/5xx. Do not block on optional Dynamo witness receipts.
- **Layer 4 (Reflection):**
  - `reflection-check.mjs` runs at PR merge/close -> checks if a recurring failure class needs promotion into a compiled test or Overlay gate.

### Track D — Monolith Decomposition & Real Cycle Burn-Down
1. **Burn the 2 remaining real runtime DAG cycles (`7 -> 2 -> 0`):**
   - `nucleus` 5-file SCC (`pending-delegations`, `lead-dev-plan-persistence`, `spawn-plan-resolution`, `user-aside`, `synthesis-completion`) — extract shared plan-todo helpers + TTL constant to a leaf.
   - `session-cleanup-manager <-> session-monitor` — narrow interface or dependency inversion.
2. **`src/mcps/` (30,831 LOC / 66 files) live-tool & security audit:** The 25 `knowledge-skills/*.server.ts` files (21,335 LOC) are **live tool handlers** loaded by `default-plugins.ts:20-29` (some use `fs`/`execSync`). Audit live tools, run a **Rivet security-audit gate** on every `execSync`/`spawn`/`fs` handler (command injection, path traversal, `ProcessSpawner` env isolation), move audited live tools to a plugin package over a shared base, and retire only unused ones.
3. **`src/processors/` + `src/postprocessor/` + `src/enforcement/` (22,037 LOC / 68 files):** Migrate live runtime callers of `PostProcessor`/`ProcessorManager` (`xray-activation.ts:237,262`, `boot-orchestrator.ts:8`, `plugin-modules.ts:122-125`) before retiring the legacy postprocessor; keep only fail-closed enforcement invariants inside External Governance.
4. **Config & legacy shims:** Retire `@deprecated` `config-loader.ts` and coalesce `config.json` -> `features.json` per `PACKAGE-SPLIT-PLUGINS.md`. Explicitly type the full `inference_governance` block in `features-config.ts` (`request_timeout_ms`, `min_confidence_threshold`, `proposal_defaults`, `local_mode`, `require_external_dynamo`) so runtime casts in `governance-service.ts` cannot drift.

### Track B — Suit v5, Teleport v5 & Upskill (Including Onboarding)
*(Depends on PR 6 Layer 1/4 contracts settling.)*
- **Suit v5 (`grok-bot/templates/house/`, seat `OP-PROC`, `SUIT-RECEIPT.md`):**
  - Hard-wire compiled eXo gates into every seat suit; shrink prose `OP-PROC` to a **1-page human-judgment Constitution**; keep `merkle-tree-check --strict`, Overlays 1–5, and PR 6 beats as the default CI + exit-gate spine.
- **Teleport v5 (`teleport/`):**
  - Migrate the 6 `teleport/onboarding/*` copies and host skill mirrors cleanly; keep `new-seat` first-class alongside `takeover`.
  - Keep explicit CLI `--allow-secret` only. Never trust a bundled Discipline "PASS" receipt at face value: verify bundle SHA-256 + receipt schema (`head_sha`, `suit_version`) **and** re-run `check:merkle --strict` locally on unpack.
  - Verify `<seat>.key` has **no trailing newline** (64 B exact, matching `live-inbox:579`'s `.strip()`) in `teleport-verify.sh` / boot so `sha256sum` matches `SEAT_KEYS.<seat>`.
- **Upskill (unifying Day-0 Onboarding + Day-N Upgrades):**
  - One CLI/flow (`0xray upskill`): **Day-0 Onboarding** installs core + suit + Discipline #1 + verifies `foundry inspect --skip-live` + `check:merkle --strict`; **Day-N Upgrade** diffs installed suit/skills/Disciplines against latest `0xray`, migrates baselines/configs safely, and re-runs compiled gates.
  - **Dynamo / Witness readiness:** When Dynamo/witness is enabled, run a read-only, zero-secret JWKS/health check (`/.well-known/witness-keys.json`, soft-warn if offline); preserve `.xray/state/witness-*.json` receipts and `features.json` `inference_governance` across Day-N upgrades; never require or copy server write keys (`DYNAMO_RECEIPT_KEY`, `VORTEX_SIGNING_KEY`, `MCP_WRITE_API_KEY`) onto client fleets.
  - **Security rules:** No arbitrary post-install script execution from skill/suit packages; reject `..` path traversal and escaping symlinks; atomic backup before config migration; never wipe seat keys, `STATION.md`, or `NOTES.md`; pin template/discipline versions/digests.

### Track C — Disciplines, Thin Host Adapter Seam & Fail-Open Security Closure
- **Discipline manifest & loader:** First-class `disciplines/` schema above `skills/` (Constitution + compiled gates + receipt schema + seat ownership). Signed Dynamo witness receipts remain an optional, record-only attestation downstream of green CI + Critic Strict PASS.
- **Thin Host Adapter seam:** Standardize one fail-closed `evaluatePreToolGate` contract across Grok-primary, TUI adapters (OpenCode/Hermes/Codex), and net-new **Claude** adapter under `src/integrations/`.
- **Close all 5 `PACKAGE-SPLIT-PLUGINS.md` fail-open cards (Rivet-gated):**
  1. **`scripts/mjs/run-grok-hook.mjs:51-68` [High]:** Keep `SESSION_EVENTS` fail-open (`{}` + stderr warning), but gate events (`pre_tool_use` / non-session) must **fail closed** (`{"decision":"deny","reason":"0xRay pre-tool gate failed to load"}`).
  2. **`src/cli/commands/doctor.ts:120` [Medium]:** Return `exitCode: issues.length > 0 ? 1 : 0` (split errors vs warnings) instead of `gogglesOff ? 1 : 0`.
  3. **Public Bifrost `validSession` (`server.mjs:3809-3816`) [High]:** Split into `canReadPublic(req)` (read-only `/history*`) vs `requireAuthenticatedSession(req)` (never short-circuits on `PUBLIC`; required for all write/drag routes) + negative test proving every mutation returns `401/403` when `PUBLIC=1`.
  4. **`@0xray/auth-xai` optional sign-in slot [Medium]:** `plugins.sign_in === null` hard-denies all write/drag routes (`403`); require OAuth `state` + PKCE `S256`, strict redirect URI allowlist, `HttpOnly; Secure; SameSite=Lax` cookies, CSRF protection, and keep `setup-xai-oauth.mjs` interactive mode strictly local (never calls `deployToRailway`).
  5. **`inference_governance.enabled` (`xray/features.json:200`, `governance-service.ts:134-153`, `SelfProposalEngine.ts:419`) [Medium]:** Unify the 3 disagreeing switches so `enabled: false` makes zero surprise outbound Dynamo calls, `enabled: true` fails closed when external Dynamo is required and unreachable, and the empty-review `evaluate_governance` payload (`PACKAGE-SPLIT-PLUGINS.md:67`) is aligned.
- **Extend `scripts/layer-dag-layers.json`** from 7 prefixes to full core coverage (including `src/integrations/governance` in External Governance) so `upward=0` enforces all 3 subsystems.

---

## 4. This Week's Cleanup Evaluation (`#1317`–`#1463`) vs. eXo v5
- **Retain as-is:** `#1463` (doctor/versioning), `#1462` (21-line runbook — keep as operator ref), `#1461` (shell-gate + spawner hardening, Fixes `#1457`), `#1459` (**P0 `ProcessSpawner` env secret-leak fix**, Fixes `#1455`), `#1451` / `#1427` / `#1383` (verified hygiene & packaging fixes), `#1435` (packaging), `#1412` (repertoire hygiene), `#1394` (Teleport Phase 5).
- **Hard-wire into eXo (compiled gates / Suit v5):** `#1458` (single-source versions -> Overlay/CI check), `#1448` (strict receipt checks -> `check:merkle --strict`), `#1445` (board logging hygiene -> PR 6 Layer 1), `#1420` (house/suit template sync -> `upskill` + Suit v5), `#1396` (governed harness -> eXo Discipline #1).
- **Retire / supersede under hookless v5:** Legacy pre/post hook shims and redundant prose-only checklists in `OP-PROC` once compiled tests + Overlays 1–5 + PR 6 Layer 1/4 are live and verified.

---

## 5. Pre-Cut Validation Gate (No v5 Tag Until All Green)
1. Final v5 roadmap reconciled by **Critic**, **Forge**, **Rivet** (security), and **Dynamo**, and merged to `0xRayAI/xray` (`docs/strategy/2026-12-0xray-v5-roadmap.md`).
2. `check:dist-boot` wired in `mill-ci.yml`; all 5 `PACKAGE-SPLIT-PLUGINS.md` fail-open cards closed with Rivet review; PR 6 live seat-key beat proof + negative auth/schema tests green.
3. Track A, B, C, D PRs merged through Critic Strict PASS (`check:merkle --strict`, `check:dag` at `0` cycles, `check:burndown`, `check:writers`, `check:ui-contracts`, `check:dist-boot`, `test:exo-e2e`, `foundry inspect --skip-live` `ok: true`).
4. **Live wear test:** Critic, Forge, and **Arch1** run, wear, and validate the integrated v5 suit + Teleport + Upskill end-to-end.
5. Only then cut & publish `0xray@5.0.0` (with peer split packages) and hand release copy/images to **0xRay Voice**.
