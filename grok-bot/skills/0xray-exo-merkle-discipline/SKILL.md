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

> **Ship status:** `tree-tool.mjs` ships today in `tree-walker-kit`; `merkle-tree-check.mjs` CLI/CI wiring (`#1395`) and the Overlay 1–5 gate scripts below are target kit gates tracked in `0xRayAI/xray#1464` (Overlay 1), `#1465` (Overlays 2–3), and `#1466` (Overlays 4–5) (not yet present in `scripts/`).

- **Overlay 1 — Code & anti-pattern:**
  - Zero-dep repo-wide one-way layer DAG (`types -> pure lib -> stores -> hooks -> components`, zero new cycles) via `scripts/check-layer-dag.mjs` + allowlist ratchet (`npm run check:dag`, wired into `npm test`).
  - Monotonic burn-down via `scripts/check-ratchet-burndown.mjs` (`npm run check:burndown` and `--prune-baseline` when legacy debt drains).
  - Repo-wide client + server single-writer ratchets locked in tests.
- **Overlay 2 — UI/UX:**
  - Pure TypeScript truth-table / transition functions + single shared view components across desktop, mobile, and modal views (`flex-nowrap` single-line action bars, notices above buttons) + `<= 1` `useState` owner scan + static JSX-gate ban.
- **Overlay 3 — Error, warning & live-contract:**
  - Zero-dependency leaf `external-api-contracts.ts` with runtime drift validators, repo-wide contradiction scan deleting dead handler branches after live probes, single warning banner slot, and internal brand-leak scan.
- **Overlay 4 — Build & bundle:**
  - `scripts/dist-boot-check.mjs` (`npm run check:dist-boot`) boots compiled `dist/` in headless Chromium and fails on any `pageerror` or empty root (wired in CI after `npm run build`).
- **Overlay 5 — Live browser + closed-loop migrations:**
  - Persisted legacy-state migration tests guarding returning-user snapshots from prior releases.
  - Tiered Merkle receipts (`requiredTier`) + Playwright E2E flows covering primary and alternate paths.

## 5. Compiled Constitution
Prose rules decay across compaction; compiled invariants do not. Every time you consolidate a writer, fix a stale UI flag, or prove a live API contract, lock it into a repo-wide test in the same PR and graduate it out of prose `OP-PROC`. Keep only human-judgment boundaries in a 1-page prose Constitution (release authority, seat separation, privacy/scrubbing, compute frugality, and Negative Test First).

## Fail
Flipping Step 1 and Step 3 · failing Implementer for Critic-owned Merkle/receipt drift · failing Strict solely for a not-yet-run post-merge live walk · overwriting `tree` directly with `tool.build(tree)` · clearing UI/error leaves with unit-only receipts · leaving consolidated invariants in prose instead of a compiled test
