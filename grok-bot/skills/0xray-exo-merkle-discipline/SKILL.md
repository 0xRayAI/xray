---
name: 0xRay eXo Merkle discipline
description: >-
  use this when owning or reviewing Merkle domain trees, adjacent-root triage,
  Strict PR gates, and the 5-Overlay compiled invariants as the Critic seat
---
# 0xRay eXo Merkle discipline

Generalized Critic seat playbook for Merkle domain trees (`tree.json` + walk records), adjacent-root triage, Strict PR gates, and compiled invariants.

## 1. Seat ownership
- **Critic owns the Merkle tree** (`tree.json` + `STEPS-*.md` walk records), adjacent-root triage, and the Strict review gate. Prebuild, review, and fix Merkle/receipt issues directly rather than failing Implementer over them.
- **Exact-SHA approval:** Critic reviews and approves on the exact commit SHA (`--match-head-commit <sha>`). Implementer merges and runs live browser walks.
- **Never fail Strict** solely because a post-merge live browser walk has not run yet.

## 2. Mandatory execution order (`1 -> 2 -> 3 -> 4 -> 5`)
Never flip Step 1 and Step 3 — flipping them creates spot-fix cascades.

1. **Merkle tree & adjacent-roots triage first (before any code):**
   - Map the symptom to its Merkle root(s) and walk every adjacent leaf and alternate surface under the same component/choice (desktop + mobile + modal, primary + alternate forms, client store + server sync, footer + preview area).
   - Verify every leaf's `owner` points to the real controller/symbol. Add or tighten leaves in `tree.json` before coding whenever a surface is under-mapped.
   - Required on all **Track 2** changes (shared controller/store/API boundary, 2+ UI flows, rule math, `>1` product file, or `>5` LOC).
2. **Negative test first (`Red -> Green`):**
   - Write a failing test reproducing the exact bug or architectural violation (unit test, contract scan, or static guardrail) and confirm it fails red before writing product code.
3. **Single-source implementation (Overlays 1–3):**
   - Fix at the root: one server writer, one client store writer, `<= 1` local `useState` owner per shared review/error flag, one pure truth-table decision function + single shared view component, a zero-dependency leaf external API contract module, and one warning banner slot.
   - Never mutate or stitch upstream rendered artifacts when serving them — serve the canonical upstream artifact untouched unless a job-level regeneration is triggered.
4. **Compiled verification gate (Overlays 1–4):**
   - Run all applicable Overlay 1–4 checks in order on the exact commit head.
5. **Exact-SHA merge -> tiered live browser verification (Overlay 5):**
   - Post Strict PASS naming the exact commit SHA (`--match-head-commit <sha>`).
   - Backport every hotfix merged to a staging or release branch to the integration branch immediately.
   - UI/UX and Error/Warning leaves require real Playwright verification — unit receipts alone cannot clear stale UI/error leaves.

## 3. Exact `tree-tool.mjs` mechanics
Upstream engine: `grok-bot/templates/house/kits/tree-walker-kit/tools/tree-tool.mjs`.
Exports: `build`, `codeHashOf`, `parseSteps`, `receiptOf`, `TIERS` (`['unit', 'integration', 'e2e', 'live-walk']`), `requiredTier`.

When editing a leaf's `expected`, `owner`, or `gate`:
1. Run `const built = tool.build(tree)` and copy recomputed hashes (`built.leaves`, `built.choices`, `built.components`, `built.root`) back onto `tree` — **never overwrite `tree` directly with `built`**.
2. Refresh affected `STEPS-current-*.md` walk records: recompute `codeHash` via `tool.codeHashOf(cwd, ownerSites(lf.owner))`, update `leafHash` to `lf.hash`, recompute `receipt` via `tool.receiptOf(tool.parseSteps(txt).leaves)`, and update `root` to `tree.meta.root`.
3. Confirm `tree-tool.mjs check` / `merkle-tree-check.mjs --strict` prints `RESULT PASS` with `0` historical/unissued records and `0` strict FAILs.
4. When backporting across branches, keep each branch's own walk records and recompute them against that branch's `tree.json`.

## 4. The 5 Overlays + closed-loop gates

> **Ship status:** shipped in the tree-walker kit (`grok-bot/templates/house/kits/tree-walker-kit/`) with repo wrappers in `scripts/`: `tree-tool.mjs`, the strict `merkle-tree-check.mjs` CLI/CI gate (`#1395`), Overlay 1 layer DAG, ratchet burn-down, and single-writer gates (`#1464`), Overlay 2 & 3 UI/UX owner and live-contract scans (`#1465`), and Overlay 4 & 5 dist boot check, zero-skip E2E gate, and migration/hand-walk templates (`#1466`).

- **Overlay 1 — Code & anti-pattern:**
  - Zero-dep repo-wide one-way layer DAG (`types -> pure lib -> stores -> hooks -> components`, zero new cycles) via `scripts/check-layer-dag.mjs` + allowlist ratchet (`npm run check:dag`, wired into `npm test`).
  - Monotonic burn-down via `scripts/check-ratchet-burndown.mjs` (`npm run check:burndown` and `--prune-baseline` when legacy debt drains).
  - Repo-wide client + server single-writer ratchets locked in tests.
- **Overlay 2 — UI/UX:**
  - Pure TypeScript truth-table / transition functions + single shared view components across desktop, mobile, and modal views (`flex-nowrap` single-line action bars, notices above buttons) + `<= 1` `useState` owner scan + static JSX-gate ban.
- **Overlay 3 — Error, warning & live-contract:**
  - Zero-dependency leaf `external-api-contracts.ts` with runtime drift validators, repo-wide contradiction scan deleting dead handler branches after live probes, single warning banner slot, and internal brand-leak scan.
- **Overlay 4 — Build & bundle:**
  - `scripts/dist-boot-check.mjs` (`npm run check:dist-boot`) boots compiled `dist/` in headless Chromium and fails on any `pageerror` or empty root (wired in CI after `npm run build`). Kit tool: `tools/dist-boot-check.mjs`; `--playwright <module>` injects a stub so unit tests need no browser.
- **Overlay 5 — Live browser + closed-loop migrations:**
  - Persisted legacy-state migration tests guarding returning-user snapshots from prior releases.
  - Tiered Merkle receipts (`requiredTier`) + Playwright E2E flows covering primary and alternate paths.
  - **Depth upgrade:** run every required E2E invocation through `scripts/run-exo-e2e.mjs` (`npm run test:exo-e2e -- <playwright args>`), which parses `--reporter=json` and exits 1 with `EXO_E2E_GATE_BLOCK` on any `skipped > 0`, `expected === 0`, `unexpected > 0`, `flaky > 0`, non-zero Playwright exit, or unparsable report.
  - Enumerate every **Entry Point x Variant x Lifecycle** cell as a `requiredTier: "live-walk"` leaf before calling a domain verified; single-screen happy paths miss cross-entry-point variant coercion.
  - Every live-walk spec asserts the **3-layer boundary proof**: UI interaction (real actions, zero `pageerror`s), live API/persistence round-trip (HTTP 200 contract or storage reload), and the final generated artifact (HTTP 200, non-zero bytes, expected dimensions/content).
  - Ban soft-pass timeout fallbacks in live E2E helpers: a timeout is a failure, never a PASS (`pollUntilComplete` in `templates/exo-hand-walk.template.spec.ts` throws).
  - Templates: `templates/legacy-state-migration.template.test.ts` and `templates/exo-hand-walk.template.spec.ts`.

## 5. Compiled Constitution
Prose rules decay across compaction; compiled invariants do not. Every time you consolidate a writer, fix a stale UI flag, or prove a live API contract, lock it into a repo-wide test in the same PR and graduate it out of prose `OP-PROC`. Keep only human-judgment boundaries in a 1-page prose Constitution (release authority, seat separation, privacy/scrubbing, compute frugality, and Negative Test First).

## 6. 4-Layer Mechanical Board & Reflection Enforcement
Prose reminders to log activity drift under load. Enforce board presence and reflection mechanically across the four pipes seats already touch:
- **Layer 1 (Zero-Memory Gate Beat Emission):** `scripts/emit-board-beat.mjs` (`npm run exo:beat`) is embedded in `check-layer-dag.mjs`, `merkle-tree-check.mjs`, `dist-boot-check.mjs`, and `run-exo-e2e.mjs`. It authenticates to `POST $LIVE_URL/activity` using the seat key (`SEAT_KEY` or `SEAT_KEYS_DIR/<seat>.key`, never `GH_TOKEN` / `ghs_*`), emits a valid Bifrost `turn/tick` payload with America/Chicago `t_ct` and sanitized `tag` (`<= 40` chars), skips cleanly (exit 0) when `LIVE_URL` or a seat key is absent, and fails loudly under `--require-board` / `EXO_BOARD_STRICT=1`.
- **Layer 2 (CI Board-Presence, Receipt & Reflection Gate):** `scripts/check-board-and-reflection.mjs` (`npm run check:board-reflection`) checks `GET $LIVE_URL/cards?seat=<seat|all>` and/or local JSONL receipts for required passing gates and freshness (`--max-age-minutes`), verifies ratchet burn-down (`--check-burndown`), and enforces Negative Test First (`--require-test-with-src`).
- **Layer 3 (Board-Driven Dispatch):** Cross-seat handoffs and verdicts (`ready`, `merge`, `critic_fail`, `ci_fail`, `live_pass`) flow through the board card queue (`inbox-queue`) and `SEAT_WEBHOOKS` so the next seat wakes from the board rather than private side-channels.
- **Layer 4 (Station Turn Exit Gate):** For non-PR turns (debugging, research, owner decisions), `check-board-and-reflection.mjs --check-turn-beat --turn-start <ISO>` verifies `last_beat_t > turn_start` before turn closeout.

## Fail
Flipping Step 1 and Step 3 · failing Implementer for Critic-owned Merkle/receipt drift · failing Strict solely for a not-yet-run post-merge live walk · overwriting `tree` directly with `tool.build(tree)` · clearing UI/error leaves with unit-only receipts · leaving consolidated invariants in prose instead of a compiled test
