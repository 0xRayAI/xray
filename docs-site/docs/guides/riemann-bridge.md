---
title: Riemann bridge
sidebar_label: Riemann bridge
---

# Riemann bridge

Dynamo's Lean 4 checker and the Riemann bridge are different projects. Both live in [chrono-warp-drive](https://github.com/htafolla/chrono-warp-drive).

The checker is `lean/` on Lean `v4.36.0`. It checks the engine's arithmetic. It does not replace the Codex, and it is not a proof of the Riemann hypothesis.

The bridge is [`lean/RiemannBridge`](https://github.com/htafolla/chrono-warp-drive/blob/main/lean/RiemannBridge/README.md). It is the limit-frame bridge from the community Lean formalization of the Riemann hypothesis and from Sutherland's Lean proof that the Schoenfeld bound is equivalent to that hypothesis.

## Community check, 15 Dec 2026

The community edition was checked in Lean `v4.37.0-rc1`.

- `leanprover-community/riemann-hypothesis` at `8d55471e`
- `lake build Main` completed 30011 jobs
- Lean exited 0 on `community/LimitFrameUnconditional.lean`
- Every `#print axioms` line reported only `propext`, `Classical.choice`, and `Quot.sound`

The axiom list and the log are in [`check/2026-12-15`](https://github.com/htafolla/chrono-warp-drive/blob/main/lean/RiemannBridge/check/2026-12-15/RECEIPT.md).

The original edition was checked from the prebuilt cache on 14 Dec 2026, in Lean `v4.33.1`. The RH submission's compiled files were restored with `lake exe cache get`, not rebuilt from source. The receipt is [`check/original-v4.33.1`](https://github.com/htafolla/chrono-warp-drive/blob/main/lean/RiemannBridge/check/original-v4.33.1/README.md). The live Dynamo service does not call the bridge. A self-hosted Dynamo does not gain this check by pointing `GOVERNANCE_ENDPOINT` at the server.
