# chrono-warp-drive, 2026

Generated 2026-12-31 04:21 CT. Visibility: **public**. Created 2025-09-09T01:47:19Z.

- Repository: https://github.com/htafolla/chrono-warp-drive
- 2026 default-branch commits: 658 (658 unique SHAs)
- 2026 merged pull requests: 57
- 2026 releases: 7
- Description on GitHub: none

## README

Title: Dynamo — Temporal Resonance Engine

> **v5.1** · Self-authenticating temporal documents grounded in live solar physics + numerological resonance
>
> Every decision or event becomes a living, verifiable temporal record — cryptographically bound to the actual state of the Sun at the moment it occurred, with alphanumeric fingerprint integrity.

Source: https://github.com/htafolla/chrono-warp-drive/blob/main/README.md

## Monthly series (UTC)

| Month | Commits | Merged PRs | Releases |
|---|---:|---:|---:|
| 2026-01 | 0 | 0 | 0 |
| 2026-02 | 0 | 0 | 0 |
| 2026-03 | 0 | 0 | 0 |
| 2026-04 | 0 | 0 | 0 |
| 2026-05 | 296 | 2 | 0 |
| 2026-06 | 134 | 0 | 0 |
| 2026-07 | 0 | 0 | 0 |
| 2026-08 | 0 | 0 | 0 |
| 2026-09 | 69 | 9 | 0 |
| 2026-10 | 45 | 12 | 7 |
| 2026-11 | 24 | 5 | 0 |
| 2026-12 | 90 | 29 | 0 |

## #33 and #34

- [#33](https://github.com/htafolla/chrono-warp-drive/issues/33) is an **issue**, not a pull request. Title: "Paid persist settled 0.01 USDC but chain persist failed (502)". State: closed. Opened 2026-11-17T16:31:42Z, closed 2026-11-17T17:16:47Z.
- [#34](https://github.com/htafolla/chrono-warp-drive/pull/34) is a merged pull request. Title: "Explain the paid persist failure and finish it from the settle receipt". Merged 2026-11-17T17:16:45Z. 9 files, +879/-89.
- Claim check: Bity's description is partly right. #33 is the paid-persist failure, but it is an issue. #34 is the fix and says "Fixes #33." The chain write failed because the submitting account did not have enough Base ETH for gas. #34 adds a gas check before settlement and a single-use resume for an already-settled payment, and says it does not itself finish the stranded persist.

Files in #34:
- documentation/docs/api.md (modified, +3/-1)
- mcp/index.ts (modified, +133/-25)
- mcp/lib/contractClient.ts (modified, +129/-43)
- mcp/lib/paidUnfulfilled.ts (added, +308/-0)
- mcp/lib/x402Exact.ts (modified, +30/-16)
- skills/dynamo-governance/SKILL.md (modified, +1/-1)
- src/__tests__/persistGas.test.ts (added, +11/-0)
- src/__tests__/writeRoutes.test.ts (modified, +255/-3)
- src/__tests__/x402Exact.test.ts (modified, +9/-0)

## Releases

- [v0.5.0](https://github.com/htafolla/chrono-warp-drive/releases/tag/v0.5.0) — 2026-10-03T14:26:07Z
- [v0.5.1](https://github.com/htafolla/chrono-warp-drive/releases/tag/v0.5.1) — 2026-10-03T15:17:11Z
- [v0.5.2](https://github.com/htafolla/chrono-warp-drive/releases/tag/v0.5.2) — 2026-10-03T15:24:09Z
- [v0.5.3](https://github.com/htafolla/chrono-warp-drive/releases/tag/v0.5.3) — 2026-10-03T15:52:40Z
- [v0.5.4](https://github.com/htafolla/chrono-warp-drive/releases/tag/v0.5.4) — 2026-10-03T16:15:17Z
- [v0.5.5](https://github.com/htafolla/chrono-warp-drive/releases/tag/v0.5.5) — 2026-10-03T16:27:43Z
- [v0.5.6](https://github.com/htafolla/chrono-warp-drive/releases/tag/v0.5.6) — 2026-10-03T16:34:46Z

## Merged pull requests

- [#1](https://github.com/htafolla/chrono-warp-drive/pull/1) feat(v4.8): Isotopic Temporal Vortex + W×M=V + Polymorphic IsotopicSignal — 2026-05-09T20:51:25Z
- [#2](https://github.com/htafolla/chrono-warp-drive/pull/2) docs(v4.5-v4.8): Add complete researcher specification and overview docs — 2026-05-09T21:51:42Z
- [#3](https://github.com/htafolla/chrono-warp-drive/pull/3) feat(contracts): GrooverIdentityToken (GRVR) + Sepolia deploy + handoff — 2026-09-09T18:28:29Z
- [#4](https://github.com/htafolla/chrono-warp-drive/pull/4) feat(grvr): OpenSea Level trait (Celestial/Resonant/Unstable/Dissonant) — 2026-09-10T14:51:02Z
- [#5](https://github.com/htafolla/chrono-warp-drive/pull/5) feat(grvr): store compositor SVG on-chain in tokenURI.image — 2026-09-10T17:50:21Z
- [#6](https://github.com/htafolla/chrono-warp-drive/pull/6) feat(grvr): OpenSea traits are visor, colorway, chassis, mark — 2026-09-10T18:25:09Z
- [#7](https://github.com/htafolla/chrono-warp-drive/pull/7) feat(grvr): accept registry 64-hex DIDs (legacy 16-hex kept) — 2026-09-13T01:23:58Z
- [#8](https://github.com/htafolla/chrono-warp-drive/pull/8) docs: record GRVR v5 Base address (64-hex DID) — 2026-09-13T01:26:24Z
- [#9](https://github.com/htafolla/chrono-warp-drive/pull/9) docs: repoint TLM source of truth to trinitarium codexData — 2026-10-03T15:23:08Z
- [#10](https://github.com/htafolla/chrono-warp-drive/pull/10) Tag seeded containers in Redis without touching the chain — 2026-09-27T22:15:45Z
- [#11](https://github.com/htafolla/chrono-warp-drive/pull/11) fix: derive isotope, coherence, and triangulation from input text — 2026-10-03T14:13:30Z
- [#12](https://github.com/htafolla/chrono-warp-drive/pull/12) fix(mcp): bind PHI to exact 5/3 from tlmConstants — 2026-10-03T16:03:46Z
- [#13](https://github.com/htafolla/chrono-warp-drive/pull/13) Lock mcp on-chain write routes — 2026-09-28T10:17:32Z
- [#15](https://github.com/htafolla/chrono-warp-drive/pull/15) Add a weekly read-only Redis backup cron job — 2026-10-03T16:27:31Z
- [#16](https://github.com/htafolla/chrono-warp-drive/pull/16) Keep a timed-out mint pending instead of resubmitting — 2026-09-28T14:09:19Z
- [#17](https://github.com/htafolla/chrono-warp-drive/pull/17) Restore DynamoDeploy chain save via a server-side proxy — 2026-10-03T16:19:50Z
- [#18](https://github.com/htafolla/chrono-warp-drive/pull/18) fix(dynamo): fail closed when the sun measurement is missing — 2026-10-03T15:02:24Z
- [#19](https://github.com/htafolla/chrono-warp-drive/pull/19) fix(container): store planetary Kp, not the signed modifier — 2026-10-03T15:14:16Z
- [#20](https://github.com/htafolla/chrono-warp-drive/pull/20) fix(security): build on Node 24.22.1 — 2026-10-23T10:20:20Z
- [#21](https://github.com/htafolla/chrono-warp-drive/pull/21) fix(security): let the Node 24.22.1 image finish install — 2026-10-23T10:31:03Z
- [#22](https://github.com/htafolla/chrono-warp-drive/pull/22) fix(security): start the Node 24.22.1 image with npx tsx — 2026-10-23T10:42:36Z
- [#23](https://github.com/htafolla/chrono-warp-drive/pull/23) fix(security): start the Node 24.22.1 image with npm start — 2026-10-23T10:51:36Z
- [#24](https://github.com/htafolla/chrono-warp-drive/pull/24) fix(security): declare the Node 24.22.1 floor in package.json — 2026-10-23T11:01:09Z
- [#26](https://github.com/htafolla/chrono-warp-drive/pull/26) fix: run Node 24.22.3 on Railway — 2026-11-11T17:50:57Z
- [#28](https://github.com/htafolla/chrono-warp-drive/pull/28) Let agents persist a govern_with_solar PASS citation — 2026-11-17T15:23:27Z
- [#30](https://github.com/htafolla/chrono-warp-drive/pull/30) Return 402 so x402 clients can pay to persist — 2026-11-17T15:36:36Z
- [#32](https://github.com/htafolla/chrono-warp-drive/pull/32) Send the Clearing facilitator token on x402 verify and settle — 2026-11-17T16:27:46Z
- [#34](https://github.com/htafolla/chrono-warp-drive/pull/34) Explain the paid persist failure and finish it from the settle receipt — 2026-11-17T17:16:45Z
- [#36](https://github.com/htafolla/chrono-warp-drive/pull/36) Prove Dynamo core engine invariants in Lean 4 — 2026-12-01T12:37:40Z
- [#38](https://github.com/htafolla/chrono-warp-drive/pull/38) ci: build the Lean proofs on every pull request — 2026-12-01T13:54:03Z
- [#39](https://github.com/htafolla/chrono-warp-drive/pull/39) fix: align Udification, the two frames, WSH, and L with the Codex — 2026-12-01T13:54:05Z
- [#41](https://github.com/htafolla/chrono-warp-drive/pull/41) proof: anchor derived time as proper time of the vortex clock — 2026-12-01T13:54:06Z
- [#42](https://github.com/htafolla/chrono-warp-drive/pull/42) docs: expert notes and Trinitarium patches for the cross-check — 2026-12-01T13:54:08Z
- [#43](https://github.com/htafolla/chrono-warp-drive/pull/43) fix: pre-redeploy hardening for the chain persist path — 2026-12-01T13:11:13Z
- [#44](https://github.com/htafolla/chrono-warp-drive/pull/44) fix: share the deployer nonce between mint and persist — 2026-12-01T13:32:34Z
- [#45](https://github.com/htafolla/chrono-warp-drive/pull/45) docs: owner approved the Exodus witness patch — 2026-12-01T13:54:09Z
- [#46](https://github.com/htafolla/chrono-warp-drive/pull/46) Archive permanent history so Redis keeps a bounded tail — 2026-12-01T15:20:18Z
- [#47](https://github.com/htafolla/chrono-warp-drive/pull/47) fix: deploy VortexTokenV41, the token the server mints against — 2026-12-02T18:15:19Z
- [#48](https://github.com/htafolla/chrono-warp-drive/pull/48) Switch Dynamo to the chained registry and fix the divine S_L display — 2026-12-02T18:15:53Z
- [#49](https://github.com/htafolla/chrono-warp-drive/pull/49) Fix inRegistry after a govern persist, build the UI from a clean checkout, document the new contracts — 2026-12-02T19:19:39Z
- [#50](https://github.com/htafolla/chrono-warp-drive/pull/50) Store a NEAR receipt from govern_with_solar — 2026-12-04T12:04:38Z
- [#52](https://github.com/htafolla/chrono-warp-drive/pull/52) fix: exact BlackHole_Seq and live MCP honesty — 2026-12-14T14:55:45Z
- [#53](https://github.com/htafolla/chrono-warp-drive/pull/53) fix: remove the unused TDF embedding and pin the live checks — 2026-12-14T15:47:00Z
- [#54](https://github.com/htafolla/chrono-warp-drive/pull/54) fix: name the embedder and retry a failed MiniLM load — 2026-12-14T16:48:06Z
- [#55](https://github.com/htafolla/chrono-warp-drive/pull/55) fix: cap abandoned MiniLM loads — 2026-12-14T17:09:07Z
- [#56](https://github.com/htafolla/chrono-warp-drive/pull/56) fix: adopt a late MiniLM success and retry after the cap — 2026-12-14T17:57:49Z
- [#57](https://github.com/htafolla/chrono-warp-drive/pull/57) fix: record the NOAA observation each score used — 2026-12-14T18:36:45Z
- [#58](https://github.com/htafolla/chrono-warp-drive/pull/58) feat: shadow solar gematria from the reference TDF — 2026-12-14T20:27:49Z
- [#59](https://github.com/htafolla/chrono-warp-drive/pull/59) feat: seal the sky proof with a v2 container hash — 2026-12-15T13:51:24Z
- [#60](https://github.com/htafolla/chrono-warp-drive/pull/60) feat: seal new Base persists with the v2 sky proof — 2026-12-15T14:33:31Z
- [#61](https://github.com/htafolla/chrono-warp-drive/pull/61) feat: name the Base and NEAR registries on the page — 2026-12-15T14:44:50Z
- [#62](https://github.com/htafolla/chrono-warp-drive/pull/62) feat(lean): add the Riemann limit-frame bridge — 2026-12-15T16:55:25Z
- [#63](https://github.com/htafolla/chrono-warp-drive/pull/63) Record the community Riemann bridge check — 2026-12-15T21:01:38Z
- [#64](https://github.com/htafolla/chrono-warp-drive/pull/64) Add the original-edition Riemann bridge receipt — 2026-12-15T23:44:13Z
- [#65](https://github.com/htafolla/chrono-warp-drive/pull/65) Add witness_with_solar observation receipts — 2026-12-18T22:03:57Z
- [#68](https://github.com/htafolla/chrono-warp-drive/pull/68) Reject paid witness dry-runs before x402 settlement — 2026-12-18T22:18:30Z
- [#69](https://github.com/htafolla/chrono-warp-drive/pull/69) Deprecate govern_with_solar and anchor Trinitarium keywords — 2026-12-18T22:41:03Z

## Milestones

- 2026-05-09: First merged pull requests: v4.8 isotopic temporal vortex work. https://github.com/htafolla/chrono-warp-drive/pull/1
- 2026-09-09: GrooverIdentityToken contract work merged. https://github.com/htafolla/chrono-warp-drive/pull/3
- 2026-10-03: Releases v0.5.0 through v0.5.6 published. https://github.com/htafolla/chrono-warp-drive/releases/tag/v0.5.0
- 2026-11-17: Issue #33 records a paid persist that settled 0.01 USDC and then failed the chain write with HTTP 502. https://github.com/htafolla/chrono-warp-drive/issues/33
- 2026-11-17: PR #34 merged, fixing #33: gas check before settlement, and a single-use paid-unfulfilled resume path. https://github.com/htafolla/chrono-warp-drive/pull/34
- 2026-12-01: Lean proofs and persist-path hardening merged. https://github.com/htafolla/chrono-warp-drive/pull/36
- 2026-12-15: Riemann bridge receipts recorded. https://github.com/htafolla/chrono-warp-drive/pull/63
- 2026-12-18: Latest merged pull request in the snapshot, #69. https://github.com/htafolla/chrono-warp-drive/pull/69
