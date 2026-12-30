# eXo knowledge-transfer intake

- **Prepared:** December 30, 2026 (CT), by Forge.
- **Pinned source:** [0xRayAI/xray main @ cdf482ba79a57689ed6fef34d17da999d328ba34](https://github.com/0xRayAI/xray/tree/cdf482ba79a57689ed6fef34d17da999d328ba34). File links below point to this commit.
- **Initial backup:** the draft Amalgamation work was saved at [`018e8e07cc67f6d7313f1e28d67f626cb8ccc6c1`](https://github.com/0xRayAI/xray/commit/018e8e07cc67f6d7313f1e28d67f626cb8ccc6c1) on `eoy-2026-amalgamation`.
- **Status:** research only. The integration guidance in section 7 is a recommendation, not implemented behavior.

## 1. What eXo is

The name has two generations of meaning:

1. **v4 exo:** the thin operating suit an agent wears at every tool call, compaction, or host swap. It covered the constitution, temperament, MCP, station, and routing. The Foundry ("mill") builds and installs suits; the exo is what the host runs. See [`docs-site/docs/architecture/v4-foundry.md`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/docs-site/docs/architecture/v4-foundry.md#L5) and [`docs-site/docs/architecture/v4-vision.md`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/docs-site/docs/architecture/v4-vision.md#L26).
2. **v5 eXo (current):** the **compiled verification and constitution spine** governing 0xRay. The [`docs/strategy/2026-12-0xray-v5-roadmap.md`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/docs/strategy/2026-12-0xray-v5-roadmap.md#L18) says explicitly that eXo is not a fourth subsystem. It turns operating rules into executable checks so that rules survive context compaction and handoffs between agents.

**0xRay eXo Merkle Discipline** is Discipline #1. A discipline sits above skills and combines a short constitution for human judgment, machine-enforced gates, a receipt contract, and explicit seat ownership. Sources: [`disciplines/README.md`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/disciplines/README.md), [`disciplines/0xray-exo-merkle-discipline/discipline.json`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/disciplines/0xray-exo-merkle-discipline/discipline.json), [`grok-bot/skills/0xray-exo-merkle-discipline/SKILL.md`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/grok-bot/skills/0xray-exo-merkle-discipline/SKILL.md).

## 2. Architecture and components

~~~text
Rule (RULES.md) -> component -> choice -> leaf in tree.json
                                      -> code owner + proof tier + walk receipt
                                      -> leaf / choice / component hashes -> meta.root

Verification: strict Merkle + 5 overlays -> 8 compiled gates -> exact-SHA Critic PASS
Runtime: Suit v5 -> suit-gate.mjs -> STATION.md -> SUIT-RECEIPT.md -> Bifrost
Governs: Inference | External Governance | Autonomous Engine
~~~

### Core subsystems governed by eXo

| Subsystem | Location | Role |
|---|---|---|
| Inference | `src/inference/`, `@0xray/repertoire` | Observes turns and traces; proposes promotions and rule refinements. |
| External Governance | `src/governance/`, `src/integrations/governance/`, `src/nucleus/delegation-gate.ts`, `src/enforcement/` | Policy, approval, spend and security boundaries. Dynamo witness receipts are optional and record-only. |
| Autonomous Engine | `src/nucleus/`, `src/delegation/`, `src/orchestrator/` | Routing, delegation, sessions, multi-agent execution. |

[xray#1506](https://github.com/0xRayAI/xray/pull/1506) mapped these subsystems into the layer DAG and put host adapters above them. All hosts use one fail-closed seam, [`src/integrations/hooks/host-pre-tool-gate.mjs`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/src/integrations/hooks/host-pre-tool-gate.mjs).

### Merkle model

[`grok-bot/templates/house/kits/tree-walker-kit/templates/LEAF-SCHEMA.md`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/grok-bot/templates/house/kits/tree-walker-kit/templates/LEAF-SCHEMA.md) defines `tree.json` as the source of truth. Each leaf states an expected rule, the owning code, and a proof. Proof tiers are `unit`, `integration`, `e2e`, and `live-walk`. A leaf's hash changes when its rule or expectation changes; `codeHash` changes when the owned source changes, expiring stale receipts. The tree engine is [`grok-bot/templates/house/kits/tree-walker-kit/tools/tree-tool.mjs`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/grok-bot/templates/house/kits/tree-walker-kit/tools/tree-tool.mjs). Existing domain trees are under [`docs/merkle`](https://github.com/0xRayAI/xray/tree/cdf482ba79a57689ed6fef34d17da999d328ba34/docs/merkle).

eXo tree hashes are truncated SHA-256 values (16 hex characters for leaf hashes, 12 for `codeHash`). Git commit SHAs are 40 hex characters. Full file SHA-256 digests are 64 hex characters. Keep these distinct in any new manifest.

### Five overlays and eight compiled gates

| Overlay | What it enforces | Commands |
|---|---|---|
| Foundation | Stored Merkle hashes, tree structure, rules, walk records, and proof tiers | `npm run check:merkle` |
| 1 — Code | One-way layer dependencies, no new cycles, monotonic debt burn-down, one writer per record | `npm run check:dag`, `check:burndown`, `check:writers` |
| 2 — UI/UX | One shared view and one owner for shared UI state; pure decision functions | `npm run check:ui-contracts` |
| 3 — Errors and contracts | Dependency-free external API contract module, runtime drift checks, one warning banner | `npm run check:ui-contracts` |
| 4 — Build | Boots the built output in headless Chromium; fails on page errors or empty root | `npm run check:dist-boot` |
| 5 — Live verification | Migration tests and Playwright runs; skipped, flaky, failed, or zero tests fail the gate | `npm run test:exo-e2e` |
| Board | Receipts, freshness, and turn reflection | `npm run check:board-reflection` |

These are the eight required gates: `merkle`, `dag`, `burndown`, `writers`, `ui-contracts`, `dist-boot`, `exo-e2e`, `board-reflection`.

In the current [`.github/workflows/mill-ci.yml`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/.github/workflows/mill-ci.yml#L38), Merkle, DAG, burn-down, writers, UI contracts, and board reflection run directly, and `check:dist-boot` runs after build against `dist/public`. `test:exo-e2e` is a separate package command and is not invoked directly by that workflow.

A live walk must prove three boundaries: real UI interaction with no page errors, an API or persistence round trip, and the final generated artifact (nonzero size and expected dimensions or content). Timeouts never count as a pass. See [`scripts/run-exo-e2e.mjs`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/scripts/run-exo-e2e.mjs) and [`grok-bot/templates/house/kits/tree-walker-kit/templates/exo-hand-walk.template.spec.ts`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/grok-bot/templates/house/kits/tree-walker-kit/templates/exo-hand-walk.template.spec.ts).

### Suit v5, receipts, and transport

- [`grok-bot/templates/house/exo/suit-gate.mjs`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/grok-bot/templates/house/exo/suit-gate.mjs) is shared by suit CI, boot, the exit gate, and upskill. `check --ci` runs the gates; `boot` requires a valid seat key. A missing or failed gate fails the suit.
- [`grok-bot/templates/house/exo/suit.json`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/grok-bot/templates/house/exo/suit.json), [`grok-bot/templates/house/exo/ci.yml`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/grok-bot/templates/house/exo/ci.yml), [`grok-bot/templates/house/exo/single-writer-boundaries.json`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/grok-bot/templates/house/exo/single-writer-boundaries.json), and [`grok-bot/templates/house/exo/merkle/tree.json`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/grok-bot/templates/house/exo/merkle/tree.json) are the installable suit template.
- [`grok-bot/templates/house/exo/SUIT-RECEIPT.md`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/grok-bot/templates/house/exo/SUIT-RECEIPT.md) uses schema `0xray-suit-receipt-v5`. [`disciplines/0xray-exo-merkle-discipline/receipt.schema.json`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/disciplines/0xray-exo-merkle-discipline/receipt.schema.json) uses `0xray-discipline-receipt-v1` and binds `discipline_digest`, `head_sha`, `suit_version`, seat, green CI, Critic's exact-SHA review, and passing gates. Receipts are records only; receivers rerun the gates locally.
- [`teleport/TELEPORT.md`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/teleport/TELEPORT.md#L49) and [`teleport/scripts/teleport-v5.py`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/teleport/scripts/teleport-v5.py) define cross-machine transfer. A bundle carries per-file digests, its own SHA-256 is sent separately, and unpack verifies every digest and reruns local Merkle checks before writing. Bundled code is never executed. Secrets travel only through the vault.
- `0xray upskill` ([`scripts/node/upskill.cjs`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/scripts/node/upskill.cjs)) handles first install and upgrades, with pinned digests, atomic backups, and preserved seat state.

### Board and reflection

[xray#1475](https://github.com/0xRayAI/xray/pull/1475) added four layers:

1. Gates automatically emit beats through [`scripts/emit-board-beat.mjs`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/scripts/emit-board-beat.mjs) (`npm run exo:beat`) to `POST $LIVE_URL/activity`, authenticated with a seat key, never a GitHub token. Local runs without board configuration skip the beat; `EXO_BOARD_STRICT=1` makes that case fail.
2. [`scripts/check-board-and-reflection.mjs`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/scripts/check-board-and-reflection.mjs) checks required passing gates, freshness, and burn-down.
3. Handoffs and verdicts (`ready`, `merge`, `critic_fail`, `ci_fail`, `live_pass`) go through Bifrost board cards and wake-only webhooks.
4. Non-PR turns must leave a beat newer than the turn start before closing.

The roadmap requires that CI contain **no seat keys**; CI runs deterministic checks itself and treats Bifrost beats as an audit trail.

### Ownership

From [`disciplines/0xray-exo-merkle-discipline/CONSTITUTION.md`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/disciplines/0xray-exo-merkle-discipline/CONSTITUTION.md): Forge implements; Critic owns Merkle trees and approves the exact commit; Critic and Rivet are reviewers. Publishing, release tags, and spending need the owner's explicit approval. No secrets or client-identifying information may be recorded or published. Each decision has one implementation and each record has one writer.

## 3. How the fleet developed eXo

Before December 22, the fleet's Merkle audit found problems behind passing tests, leading to the security fixes in [xray#1434](https://github.com/0xRayAI/xray/pull/1434) and the domain trees in [xray#1435](https://github.com/0xRayAI/xray/pull/1435).

The v5 discipline originated outside `0xRayAI`, in a public upstream KT chain named by [xray#1562](https://github.com/0xRayAI/xray/issues/1562):

- [usmail-ai/xray#26](https://github.com/usmail-ai/xray/issues/26) (Dec 23): field feedback on rehashing, receipt invalidation, and Critic ownership of trees.
- [usmail-ai/xray#27](https://github.com/usmail-ai/xray/issues/27) (Dec 24): the Negative-Test-First and five-overlay KT packet. Its comments added [deeper live-walk requirements](https://github.com/usmail-ai/xray/issues/27#issuecomment-8040858484), [a ban on timeout fallbacks](https://github.com/usmail-ai/xray/issues/27#issuecomment-8041179773), and [the four-layer board design](https://github.com/usmail-ai/xray/issues/27#issuecomment-8041462253).
- [usmail-ai/xray#28](https://github.com/usmail-ai/xray/issues/28) (Dec 28): **Phase 0 Upfront eXo**, where Critic writes a five-overlay packet on the issue before any code exists.

The 0xRay fleet then landed the following in sequence. Every PR listed here was opened by `forge0x1[bot]` and is merged.

| PR | Merged (CT) | Merge commit | Change |
|---|---|---|---|
| [xray#1435](https://github.com/0xRayAI/xray/pull/1435) | Dec 22, 9:02 AM CST | [`17b0ad6972954e6d264d693fe4240d581efd0e20`](https://github.com/0xRayAI/xray/commit/17b0ad6972954e6d264d693fe4240d581efd0e20) | Precursor: Logic/State/Proof Merkle docs, upgraded tree-tool, three domain trees. |
| [xray#1467](https://github.com/0xRayAI/xray/pull/1467) | Dec 24, 10:46 AM CST | [`ecbc1cae44d9b1a6f36e7c799d6407a3a8582360`](https://github.com/0xRayAI/xray/commit/ecbc1cae44d9b1a6f36e7c799d6407a3a8582360) | Discipline #1 skill, from Critic's draft. |
| [xray#1468](https://github.com/0xRayAI/xray/pull/1468) | Dec 24, 11:04 AM CST | [`ca9e58f148584844dca96ce0250aba0213b21da9`](https://github.com/0xRayAI/xray/commit/ca9e58f148584844dca96ce0250aba0213b21da9) | Strict Merkle checker and CI gate; closes [xray#1395](https://github.com/0xRayAI/xray/issues/1395). |
| [xray#1469](https://github.com/0xRayAI/xray/pull/1469) | Dec 24, 11:28 AM CST | [`d516f0b5102c35fc8433d5243f6caa8ea8629cd5`](https://github.com/0xRayAI/xray/commit/d516f0b5102c35fc8433d5243f6caa8ea8629cd5) | Overlay 1: layer DAG, burn-down, single-writer gates; closes [xray#1464](https://github.com/0xRayAI/xray/issues/1464). |
| [xray#1470](https://github.com/0xRayAI/xray/pull/1470) | Dec 24, 12:18 PM CST | [`629b948f01f733be1cf442da99a5b6c185f7937d`](https://github.com/0xRayAI/xray/commit/629b948f01f733be1cf442da99a5b6c185f7937d) | Overlays 2–3: UI ownership and live API contracts; closes [xray#1465](https://github.com/0xRayAI/xray/issues/1465). |
| [xray#1472](https://github.com/0xRayAI/xray/pull/1472) | Dec 24, 12:32 PM CST | [`ff509c2b438f1613972cbd20b87dc4f808eb106e`](https://github.com/0xRayAI/xray/commit/ff509c2b438f1613972cbd20b87dc4f808eb106e) | Overlays 4–5: dist boot, zero-skip E2E, migration templates; closes [xray#1466](https://github.com/0xRayAI/xray/issues/1466). |
| [xray#1473](https://github.com/0xRayAI/xray/pull/1473) | Dec 24, 3:45 PM CST | [`6a861628d2bbe30c0fa5f8ae4443f29b2ea08bd7`](https://github.com/0xRayAI/xray/commit/6a861628d2bbe30c0fa5f8ae4443f29b2ea08bd7) | Fixes false-positive UI scan on TSX generic arrows; closes [xray#1471](https://github.com/0xRayAI/xray/issues/1471). |
| [xray#1474](https://github.com/0xRayAI/xray/pull/1474) | Dec 24, 3:46 PM CST | [`28f83b6708b1978c0910d5474de3b37ceb74f447`](https://github.com/0xRayAI/xray/commit/28f83b6708b1978c0910d5474de3b37ceb74f447) | Publishes v5 roadmap reconciled by Critic, Forge, Rivet, and Dynamo. |
| [xray#1475](https://github.com/0xRayAI/xray/pull/1475) | Dec 24, 4:18 PM CST | [`9a676e87df5345a10453d7766ac4358358a25a7f`](https://github.com/0xRayAI/xray/commit/9a676e87df5345a10453d7766ac4358358a25a7f) | PR 6: four-layer board and reflection enforcement. |
| [xray#1478](https://github.com/0xRayAI/xray/pull/1478) | Dec 24, 11:41 PM CST | [`70a7a8d46acac79a736fe88a06f83b52c4f1b353`](https://github.com/0xRayAI/xray/commit/70a7a8d46acac79a736fe88a06f83b52c4f1b353) | Wires dist boot check into PR CI; closes [xray#1476](https://github.com/0xRayAI/xray/issues/1476). |
| [xray#1502](https://github.com/0xRayAI/xray/pull/1502) | Dec 26, 2:05 PM CST | [`084e3c12ac872748a0abd568f947cc7c89e8962f`](https://github.com/0xRayAI/xray/commit/084e3c12ac872748a0abd568f947cc7c89e8962f) | Track D security: fixes 11 P1 knowledge-skills findings from Rivet's audit. |
| [xray#1506](https://github.com/0xRayAI/xray/pull/1506) | Dec 26, 2:24 PM CST | [`b5b3b9cfe66a2725d4f5ad1d9aab0ccd7982b9e0`](https://github.com/0xRayAI/xray/commit/b5b3b9cfe66a2725d4f5ad1d9aab0ccd7982b9e0) | Unified layer DAG, shared fail-closed host gate, machine-readable disciplines. |
| [xray#1507](https://github.com/0xRayAI/xray/pull/1507) | Dec 26, 2:45 PM CST | [`937cf643a304c7ffd98d924115a501b9c818c7f7`](https://github.com/0xRayAI/xray/commit/937cf643a304c7ffd98d924115a501b9c818c7f7) | Suit v5, Teleport v5, unified upskill; closes Critic's issue [xray#1505](https://github.com/0xRayAI/xray/issues/1505). |
| [xray#1569](https://github.com/0xRayAI/xray/pull/1569) | Dec 28, 10:01 AM CST | [`becf0ba55e5d4ec08a359f3c0db79b447ef2f0e2`](https://github.com/0xRayAI/xray/commit/becf0ba55e5d4ec08a359f3c0db79b447ef2f0e2) | Adds public Lexicon and eXo spine diagrams; closes [xray#1568](https://github.com/0xRayAI/xray/issues/1568). |

Supporting changes:

- [xray#1479](https://github.com/0xRayAI/xray/pull/1479) — [`ce8ac080a1a821c136655205c55667181b2fa959`](https://github.com/0xRayAI/xray/commit/ce8ac080a1a821c136655205c55667181b2fa959) — reduced recorded dependency cycles from 7 to 2.
- [xray#1492](https://github.com/0xRayAI/xray/pull/1492) — [`396e9b1c732fa45b5cb001de8a2eb9c6d14eb6ab`](https://github.com/0xRayAI/xray/commit/396e9b1c732fa45b5cb001de8a2eb9c6d14eb6ab) — removed the last two runtime cycles. The current [`scripts/layer-dag-allowlist.json`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/scripts/layer-dag-allowlist.json) records 0 cycles and 0 upward violations.
- [xray#1501](https://github.com/0xRayAI/xray/pull/1501) — [`24729a4d7f54c68be89212500791c0dcb3092d91`](https://github.com/0xRayAI/xray/commit/24729a4d7f54c68be89212500791c0dcb3092d91) — retired the legacy config loader and migrated processor runtime callers.
- [xray#1512](https://github.com/0xRayAI/xray/pull/1512) — [`2d83ee4869404376288f8ef89551d6a0abb06d8f`](https://github.com/0xRayAI/xray/commit/2d83ee4869404376288f8ef89551d6a0abb06d8f) — removed a broken partial grok-bot copy from the root package.
- [xray#1516](https://github.com/0xRayAI/xray/pull/1516) — [`86b6cdcb41f293db0e946ed4e842cc89609935ae`](https://github.com/0xRayAI/xray/commit/86b6cdcb41f293db0e946ed4e842cc89609935ae) — added verified hotpack cut, wear, status, and graduate workflow.
- [xray#1544](https://github.com/0xRayAI/xray/pull/1544) — [`fa0558da8f743da4a8b45aaa6e4f583f9b89c8d3`](https://github.com/0xRayAI/xray/commit/fa0558da8f743da4a8b45aaa6e4f583f9b89c8d3) — made Critic review claims atomic to prevent duplicate reviews.
- [xray#1553](https://github.com/0xRayAI/xray/pull/1553) — [`62d5f77fc77e68209802b744a7307775d39e0769`](https://github.com/0xRayAI/xray/commit/62d5f77fc77e68209802b744a7307775d39e0769) — prepared the 5.0.0 version; the current `package.json` says `5.0.0`.
- [xray#1555](https://github.com/0xRayAI/xray/pull/1555) — [`caab01068329d56e725e9155800500bd8b636ff9`](https://github.com/0xRayAI/xray/commit/caab01068329d56e725e9155800500bd8b636ff9) — enforced all seven documentation and version surfaces in the release gate.
- [xray#1571](https://github.com/0xRayAI/xray/pull/1571) — [`4d6838cd2988b70d59a957a90176e85e1b20c6ac`](https://github.com/0xRayAI/xray/commit/4d6838cd2988b70d59a957a90176e85e1b20c6ac) — reads the board clock beat and refuses a push the board rejects.

On December 28, [xray#1562](https://github.com/0xRayAI/xray/issues/1562) recorded that Critic could not push Merkle restamps. After adopting the Phase 0 packet, Blaze's decision gave `critic0x` write access limited by convention to Merkle trees and walk receipts on PR branches, never product code or merges. The issue closed after [that permission was verified](https://github.com/0xRayAI/xray/issues/1562#issuecomment-8153194325).

## 4. Diagrams

| Asset | Source | What it shows |
|---|---|---|
| [`docs-site/static/img/0xray-exo-spine.png`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/docs-site/static/img/0xray-exo-spine.png) | [`becf0ba55e5d4ec08a359f3c0db79b447ef2f0e2`](https://github.com/0xRayAI/xray/commit/becf0ba55e5d4ec08a359f3c0db79b447ef2f0e2) | Current public 1920×1080 diagram, "0xRay eXo — The Compiled Suit Spine": boot and memory, eight compiled gates, receipts and handoffs. |
| [`docs-site/static/img/0xray-lexicon-diagram.png`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/docs-site/static/img/0xray-lexicon-diagram.png) | same commit | Companion vocabulary: Suit, Wear, Station, Teleport, Packet, Handoff, Card, Receipt, Confer, Bifrost. See also [`grok-bot/LEXICON.md`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/grok-bot/LEXICON.md). |
| [`docs-site/static/img/exo-skeleton-v4.jpg`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/docs-site/static/img/exo-skeleton-v4.jpg), [`docs-site/static/img/exo-skeleton-v4-ignition.jpg`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/docs-site/static/img/exo-skeleton-v4-ignition.jpg) | last changed [`6521143383d387920e37af7e9f03c8430e3fb5a6`](https://github.com/0xRayAI/xray/commit/6521143383d387920e37af7e9f03c8430e3fb5a6) | Historical v4 exo artwork. The first shows a suited agent with Loop, Chain, State, and Boundary on its arm. |
| [`scripts/media/compose-exo-v4.sh`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/scripts/media/compose-exo-v4.sh), [`scripts/media/exo-v4-hero.html`](https://github.com/0xRayAI/xray/blob/cdf482ba79a57689ed6fef34d17da999d328ba34/scripts/media/exo-v4-hero.html), `scripts/media/exo-v4-plate*.jpg` | same historical commit | Sources and plates for the older v4 media. |

At the pinned commit, the two December 28 diagrams are standalone images; [xray#1569](https://github.com/0xRayAI/xray/pull/1569) noted they were not yet referenced by a docs page.

## 5. Coverage across 0xRayAI repositories

I searched GitHub issues, pull requests, and code for `exo` across the organization, and inspected all 14 repositories visible to the Forge GitHub App. For each default branch I read commits since December 15, 2026, issues and PRs updated since that date, and file paths. I also scanned the text of every non-xray default branch. Non-default branches were checked by branch name only.

| Repository | Default-branch head inspected | Commits since Dec 15 | Issues/PRs updated since Dec 15 | Findings |
|---|---|---:|---:|---|
| [0xRayAI/0xray.dev](https://github.com/0xRayAI/0xray.dev) | `75a5990c12e9830ab29412f21e8e141df57b0584` | 1 | 1 | Two links to earlier v4 exo docs in [`llms.txt`](https://github.com/0xRayAI/0xray.dev/blob/75a5990c12e9830ab29412f21e8e141df57b0584/llms.txt#L19-L21). |
| [0xRayAI/agentuimanifest](https://github.com/0xRayAI/agentuimanifest) | `a428d94cf25432437b92371d650e7ee19e1de963` | 0 | 0 | No standalone eXo match. |
| [0xRayAI/bifrost](https://github.com/0xRayAI/bifrost) | `ced43b3fa73dcb0c4340c552e1134ee816e4b295` | 44 | 80 | No literal eXo match; related transport and coordination work (below). |
| [0xRayAI/clearing](https://github.com/0xRayAI/clearing) | `59eba6dc53dc671937d0af4fecce302e1d47f1ff` | 0 | 0 | No standalone eXo match. |
| [0xRayAI/light-capsule](https://github.com/0xRayAI/light-capsule) | `71a77353c91a5997983fbc835857231d80fbd953` | 28 | 18 | No standalone eXo match. |
| [0xRayAI/muse-house](https://github.com/0xRayAI/muse-house) | `3ffbc622a3142b2aceb8c5389a47e2753e33634f` | 0 | 0 | No standalone eXo match. |
| [0xRayAI/near-agents](https://github.com/0xRayAI/near-agents) | `5fc1f67d215698ce523ac5d00f50fa462b7513f6` | 0 | 0 | No standalone eXo match. |
| [0xRayAI/ops-0xray](https://github.com/0xRayAI/ops-0xray) | `aba67821c80fe41dc78a86438e72db6e5a4509fe` | 0 | 0 | No standalone eXo match. |
| [0xRayAI/repertoire](https://github.com/0xRayAI/repertoire) | `0c223ddddd9f6683b31ba874e8935b96d7709b0f` | 0 | 0 | Legacy description of the worn suit in [`data/subject-overlay.json`](https://github.com/0xRayAI/repertoire/blob/0c223ddddd9f6683b31ba874e8935b96d7709b0f/data/subject-overlay.json#L18), plus two test fixtures. |
| [0xRayAI/review-suit](https://github.com/0xRayAI/review-suit) | `54209fee11f0432847a4ea75e19f8950f9a7dc23` | 0 | 0 | No standalone eXo match. |
| [0xRayAI/xray](https://github.com/0xRayAI/xray) | `cdf482ba79a57689ed6fef34d17da999d328ba34` | 162 | 221 | Canonical implementation. |

Three private organization repositories were also checked; none contained a v5 eXo implementation, and their details are omitted because this report is stored in a public repository.

Related cross-repository work in Bifrost:

- [bifrost#204](https://github.com/0xRayAI/bifrost/pull/204), commit [`a02b56f342aab524b2529af59b528ed3bd38cc7b`](https://github.com/0xRayAI/bifrost/commit/a02b56f342aab524b2529af59b528ed3bd38cc7b): authenticated streaming Teleport relay, closing [xray#1559](https://github.com/0xRayAI/xray/issues/1559).
- [bifrost#198](https://github.com/0xRayAI/bifrost/issues/198), [bifrost#199](https://github.com/0xRayAI/bifrost/pull/199), and [bifrost#200](https://github.com/0xRayAI/bifrost/issues/200): reports and fixes about delivering KT handoffs through Bifrost, including waking Critic for a confer.
- [bifrost#240](https://github.com/0xRayAI/bifrost/pull/240) ([`e2d86d80cdee5524737757e4656372a258f4d44a`](https://github.com/0xRayAI/bifrost/commit/e2d86d80cdee5524737757e4656372a258f4d44a)) and [bifrost#241](https://github.com/0xRayAI/bifrost/pull/241) ([`ced43b3fa73dcb0c4340c552e1134ee816e4b295`](https://github.com/0xRayAI/bifrost/commit/ced43b3fa73dcb0c4340c552e1134ee816e4b295)): added the parked `video` and `doodle` seats, which are named contributors for the Amalgamation media in [xray#1578](https://github.com/0xRayAI/xray/issues/1578).

The separate KT requests [xray#1556](https://github.com/0xRayAI/xray/issues/1556) and [xray#1557](https://github.com/0xRayAI/xray/issues/1557) concern personal-assistant research and voice/image creation; they are not eXo architecture.

## 6. Gaps and inconsistencies

- **The roadmap is a historical plan.** The December 24 roadmap still says not to cut `0xray@5.0.0` until live wear tests by Critic, Forge, and Arch1 pass. Several gaps it listed were since fixed. The source tree now declares version `5.0.0`, while the newest published GitHub release returned by the API is [v4.2.6](https://github.com/0xRayAI/xray/releases/tag/v4.2.6). No live verification was run for this intake.
- **Terminology differs across repositories.** Repertoire's subject overlay describes the exo as the three-subsystem OS itself; the v5 roadmap defines eXo as the spine governing those three systems. Use the v5 definition.
- **Open related issues:** [xray#1511](https://github.com/0xRayAI/xray/issues/1511) (wear as a hotpack and extended seat wear test) is open. The upstream KT issues #26–#28 also remain open.
- **The current Amalgamation script is a draft.** `reports/eoy-2026/amalgamate.py` only builds a collage. It does not scan for secrets, verify image integrity, hash files, include media, or match Arch1 reports by seat name (it picks the first Arch1 Markdown file). It also writes absolute local paths into the manifest.

## 7. What Amalgamation must align with in eXo

I found no existing dedicated Amalgamation module or eXo integration in the searched repositories. Amalgamation should consume the existing eXo contracts rather than become a second verification system.

1. **Phase 0 before code.** Attach a five-overlay packet to [xray#1578](https://github.com/0xRayAI/xray/issues/1578) or a dedicated Amalgamation card. Have Critic define an Amalgamation domain tree with `RULES.md` and leaves covering every fleet × report/image/media case, including missing, valid, and corrupt inputs. Write failing tests before changing the draft.
2. **Use the existing drop contract.** [xray#1578](https://github.com/0xRayAI/xray/issues/1578) specifies that `voice` coordinates contributions to `reports/eoy-2026/xray-fleet/members/<seat>.md`, `images/<seat>.png` (1024×1024), `media/doodle/*`, and `media/video/*` on `eoy-2026-amalgamation` only. The deadline is 4:10 AM CT on December 31 for the 4:15 AM CT run. Ignore `.gitkeep` placeholders. Blaze SC uses the root `members/` and `images/`; Arch1 uses `arch1/`.
3. **Identity and single writer.** Identify seats as `fleet:seat`, because forge, critic, herald, and nibbler exist on more than one fleet. Let each fleet write only its own drop directory, and let one designated builder write the combined manifest and collage. Match reports to images by exact seat slug.
4. **Integrity modeled on Teleport v5.** Record relative paths, byte sizes, and full SHA-256 for every input and generated output, plus the source commit per fleet. Sort entries deterministically. A receiver must recompute hashes and rerun checks; an included "PASS" is not approval. Keep the Amalgamation data manifest separate from eXo approval receipts; if a merge needs an eXo receipt, produce the existing `0xray-discipline-receipt-v1` through the normal gate flow.
5. **Privacy before any write.** Scan inputs before merging and fail closed. Follow Teleport's rules: block secret files and credentials, allow labeled SHA-256 digests, reject path traversal and escaping symlinks, and never execute incoming content. `0xRayAI/xray` is **public**, so also exclude private-repository inventories, personal details, and client information. The original repository index was withheld from this branch because it enumerates private repositories.
6. **Match media rules.** Enforce the [xray#1578](https://github.com/0xRayAI/xray/issues/1578) limits: valid 1024×1024 portraits, recap images in PNG/JPG up to 5 MB, and playable H.264/AAC MP4 up to 25 MB. The earlier collage target of a JPEG no larger than 4.8 MB is stricter and remains compatible.
7. **Gates and proof.** Add negative tests for a fake secret, an escaping symlink, a corrupt image, a hash mismatch, and a duplicate seat across fleets. Generate the collage and any interactive report from the same canonical manifest. Verify the collage dimensions and bytes, and use Playwright through `npm run test:exo-e2e` for the interactive Page, including a missing-fleet case.
8. **Board handoff.** Report scan, build, and verification results on the Bifrost card with a commit SHA through the existing `exo:beat` mechanism. Keep board calls outside the pure merge logic so the same inputs always produce the same output. Never copy seat keys between fleets.
9. **Approval and publishing.** Forge implements and Critic approves the exact SHA after green CI. Dynamo witnesses are optional. Merging to `main`, releasing, or publicly distributing a collage remains a separate decision.

## Addendum: eXo #33 & #34 Engineering Intake (Forge)

Sources: [usmail-ai/xray#33](https://github.com/usmail-ai/xray/issues/33) (body and three comments) and [usmail-ai/xray#34](https://github.com/usmail-ai/xray/issues/34) (body, README, and three code comments). Both issues were open when saved. Test and trial results below are as reported in those issues; Forge did not rerun them. The plans are recommendations. Amalgamation remains on hold until Blaze lifts the build hold.

### 1. #33: per-leaf receipt binding and `reseal`

- **Problem.** `verify --tree` required every `RECEIPT … | root <meta.root>` to equal the current tree root. Any leaf change moved the root, forcing every walk record to be rewritten. In one downstream merge batch, three consecutive PRs conflicted on 43 files each without any real change.
- **Binding.** `bindCheck` keeps each `LEAF` bound to its `leaf_id`, build, and exact declared scenario. `leafHash` covers the leaf's rule, path, and expected result. With `--repo`, `codeHash` covers the live owner files. A changed leaf or changed owner code still fails with `STALE RECEIPT`, and missing required hashes still fail. The `RECEIPT` still carries `build` and `receipt`, and its build must match the leaves. It never carries a root: `bindCheck` now refuses even a matching root with `receipt carries the tree root … drop the root`. The tree itself keeps `meta.root`.
- **Migration and core patch.** The downstream validation migrated 42 records and reported strict PASS on 555 leaves / 42 records, with 30/30 tree-tool tests and an unchanged root. Comment 3 supplies `per-leaf-receipts.patch` against `0xRayAI/xray@cdf482b`. It changes the kit's `tree-tool.mjs`, `tree-tool.test.mjs`, `merkle-tree-check.mjs`, `KIT.md`, and `STEPS-TEMPLATE.md`, plus `src/__tests__/unit/merkle-tree-check.test.ts`, and removes the root from the single record `docs/merkle/walks/STEPS-b4dc220b-mergeVotes.md`. Critic reports 28 tree-tool tests, related vitest files, and `check:merkle` passing there. Forge checked that this patch still applies cleanly (`git apply --check`); it was not applied.
- **Migration caveat.** The generic downstream `sed` only removes a root immediately before ` | receipt `. The core record has ` | leaves …` between those fields, so use the core patch or a migration limited to the root field on `RECEIPT` lines.
- **`reseal`.** Run after merging the base branch into a tree PR (documented downstream as `npm run tree:reseal`). The downstream `reseal.mjs` counts every leaf, writes `totalLeaves` and `leafCount`, runs `tree-tool.mjs check <tree.json> --write` to restamp node hashes and the root, prints `RESEAL: leaves=… root=…`, and then runs `merkle-tree-check.mjs --strict`, whose failure fails the command. It writes only `tree.json` and never walk records, so it cannot refresh an expired `leafHash` or `codeHash`; a stale leaf still needs a new walk.
- **`reseal` caveats for core.** The downstream script uses placeholder paths, suppresses errors from the intermediate `check --write`, and writes the tree before the strict gate decides. A core port should resolve real paths for each domain tree, fail on unexpected errors, and verify that walk records are unchanged. The core patch does not include `reseal`, and #34 lists reseal and batch merging as later-wave work.

### 2. #34: standalone `exo-gates/` kit and the `0xRayAI/xray@cdf482b` trial

The kit lives at the repo root in `exo-gates/` (or `gatesDir`), with root config `exo-gates.json` and state in `exo-state/`. It needs Node 20+ and git; the errors and imports ratchets also need `typescript`.

| Component | Behavior |
|---|---|
| `run-suite.mjs` | Creates temporary worktrees of the current base tip and of the PR head merged into it, leaving the caller's checkout untouched. It runs gate code from the base worktree with `EXO_BASE` set to the base commit, and reads config, decision definitions, and the secret allowlist from that commit, so a PR cannot weaken its own gates. Order: secret range scan, negative-first, ratchets, decision owners (if enabled), then `suite`. It posts `suite/merged` on the head with `base=<sha>`. Local `--head <ref> --base <ref>` posts nothing. |
| `merge-guard.mjs` | `merge-guard.mjs <pr> <reviewed-sha>` requires the full reviewed head SHA and the newest successful `suite/merged` status from `trustedLogins`, bound to the current base tip. CI alone never passes; a red CI check still blocks. Only `--merge` merges, pinning the head with `--match-head-commit`. |
| `negative-first.mjs` | Copies changed tests onto the merge base and requires at least one new or changed test file to fail there; a load failure counts. Supports node:test and vitest. Reviewer-checked escape labels are `no-negative-test:refactor`, `no-negative-test:test-only`, and `no-negative-test:docs`; only the refactor label covers app source. |
| `ratchet.mjs` | Counts `errors` (swallowed errors, floating promises, e2e soft passes), `imports` (CommonJS, default exports, deep relative imports), and `codex` (TODO/FIXME markers, TypeScript suppressions, `any`, and app-only console calls). Growth fails per file and per rule. `--seed` records the first baseline; `--write` only lowers it. Inside the merge suite, the base commit's counts are the limit. |
| `secret-scan.mjs` | `--range base..head` scans added lines in every commit, including merge commits, so a secret added and then removed is still caught. It also rejects env files. Allowlist entries in `exo-state/secret-allowlist.json` need a file, rule, and reason, and come from base. With no range, it scans tracked files. |
| `decision-owners.mjs` | `exo-state/decision-owners.json` maps each question to one exported owner function (`file:function`). It fails on a missing owner, a second declaration of the owner, or re-derivations above baseline. It complements core's existing `single-writer-ratchet.mjs`, which guards writes. Enabled with `"decisions": true`. |
| `break-it.mjs` | Runs `exo-state/probes.json`. Each probe names a `rule`, `gate`, `file`, and `expect`, and changes the file with `find`/`replace`, `append`, or `create` in a throwaway worktree of HEAD. The gate must pass before the break and fail afterward with the expected text. A green gate, a different failure, a timeout, a no-op break, or an empty probe list fails the run. |

**Trial findings at `cdf482b`:**

- All 13 kit tests passed, and five probes were caught (each count ratchet, decision owners, and per-leaf receipts). The merged suite passed a clean change and blocked a change that added a default export, but it ran only one test file.
- `negative-first` passed on five recent fix commits. One touched only an extensionless script and was skipped until its path was named in `extraSource`.
- Across the last 11 merges, the secret range scan was clean. Two merges would have been blocked by ratchets:
  1. **One more `console` call in a CLI command.** This matches `consoleLog`, which counts `console` log, warn, error, info, debug, and trace calls in non-test files under `app`.
  2. **Deep relative imports in a test.** This matches `deepRelative`, which flags imports going up three or more folders. The imports ratchet reads every JS/TS file under `app`, including tests.
  The issue does not name the two commits or files.
- A whole-tree secret scan reported 45 existing hits, mostly in docs and fixtures. The merge suite scans only the PR's commits.
- GitHub status and merge calls were exercised only against a stub, not a live PR.

**Recommended tuning.** The README says to replay recent merges and tune before enforcing, offering `disabledRules` or `exclude`. Prefer a narrow fix: skip `consoleLog` only for designated CLI command files under `src/cli/`, and skip `deepRelative` only for test files (`isTest` already identifies `src/__tests__/`). Both need a small change in `ratchet.mjs`, since `disabledRules` turns a rule off everywhere and `exclude` matches path substrings and removes the file from every ratchet. Keep `defaultExport` and the non-CLI, non-test versions of both rules enforced.

**`extraSource` wiring.** Add an array of regular-expression strings to the root `exo-gates.json`. For example:

~~~json
{
  "extraSource": [
    "^house/live/tools/[^./]+$",
    "^bin/[^./]+$"
  ]
}
~~~

`house/live/tools/` contains extensionless scripts such as `live-inbox`, `live-cards`, `open-issue`, and `open-pr`. This checkout has no root `bin/`; keep that pattern only if extensionless scripts exist there, or list exact files. `"extraSource": ["^tools/"]` is the pattern in the kit's own test. `extraSource` is read only by `negative-first`: matching files become source even outside `source`, and they are treated as app source, so only `no-negative-test:refactor` exempts them. Test-side files remain excluded. It does not add these scripts to the ratchets or to decision-owner checks. Like the rest of the config, it takes effect only after it merges into base.

**Known limits.** GitHub pins only the head at merge time, so the base can move between the last check and the merge; keep a single merger. The suite runs PR tests with the runner's permissions and must not run on untrusted forks. Renaming a file with violations counts as ratchet growth. `findSecrets` skips lines longer than 4,000 characters.

### 3. Proposed integration sequence for `0xRayAI/xray`

Each PR goes through green CI and Critic's exact-SHA review, and only Forge merges as `forge0x1[bot]`.

1. **PR 1 — #33 per-leaf receipts.** Apply `per-leaf-receipts.patch` to `grok-bot/templates/house/kits/tree-walker-kit/tools/tree-tool.mjs` and the accompanying tests, docs, and single walk record in one atomic change, since the new checker rejects old receipts. Write the new tests first and confirm they fail on base. Run the tree-tool tests, `src/__tests__/unit/merkle-tree-check.test.ts`, `src/__tests__/unit/tree-tool-check.test.ts`, and `npm run check:merkle`; confirm tree roots are unchanged and the leafHash and codeHash expiry tests still fail on change. Search for other receipt writers, including installed suit copies, before merging.
2. **PR 2 — optional core `reseal`.** Adapt the helper into the kit against `grok-bot/templates/house/kits/tree-walker-kit/tools/tree-tool.mjs` and `scripts/merkle-tree/merkle-tree-check.mjs`, supporting the three `docs/merkle/` domain trees rather than one hard-coded tree. Test that it updates counts and root, leaves walk records byte-identical, and fails on a stale receipt. Because #34 holds reseal for a later wave, this can wait without blocking the other PRs.
3. **PR 3 — add and tune `exo-gates/` locally.** Copy the README and 13 code and test files from #34 into root `exo-gates/` and add `exo-gates.json` for `0xRayAI/xray`, `origin/main`, the real source and app directories, `extraSource`, and the full required suite. Include `grok-bot/templates/house/kits/tree-walker-kit/` in `source` if kit changes should require a negative-first test. Set `trustedLogins` to the actual status-posting bot and set `ciCheck` to a real CI job name: the default is `test`, while `.github/workflows/mill-ci.yml` names jobs such as `Quality Checks` and `Comprehensive tests`, and an unmatched name would let red CI go unnoticed by the merge guard. Apply the two ratchet adjustments, add tests that CLI and test-file exceptions are narrow, and run `ratchet.mjs --seed`. Review the 45 whole-tree secret hits separately; allowlist only confirmed false positives. Do not connect blocking CI yet until the replay is clean.
4. **PR 4 — connect the trusted runner.** Launch `run-suite.mjs` and `merge-guard.mjs` themselves from a checkout of the base commit, and add `node --test exo-gates/exo-gates.test.mjs` and `node exo-gates/break-it.mjs` to enforcement, writing one probe per enforced rule in `exo-state/probes.json`. Keep the existing eight eXo gates. The first install only becomes active after it merges to base. Replay recent merges, run the full core suite once, and then prove the flow on one real trusted PR. Keep Forge as the single merger and require Critic's approval before calling the merge guard.
5. **PR 5 — decision owners.** Start with a few existing decisions in `exo-state/decision-owners.json`, such as receipt freshness owned by `bindCheck`. Run `decision-owners.mjs --seed` and set `decisions` to true only in a later PR, because the suite reads questions and baselines from base. Retain `npm run check:writers`.
6. **Later waves.** Follow #34's suggested bar of about 20 real merges with no bypass, false block, or manual step before porting decision models, the receipt ratchet, batch merging, the mutation gate, coverage, or the leaf schema.

### 4. Updated Amalgamation blueprint (after Blaze lifts the hold)

This refines section 7 and replaces any earlier plan to bind verification receipts to a global `manifest_root`.

1. **Per-item receipts.** Give each `fleet:seat` item (`blaze-sc`, `xray-ai`, `arch1`) its own receipt file. `itemHash` is SHA-256 of canonical JSON containing the item ID, owner fleet, and sorted relative paths and roles of its report, portrait, and media. `artifactHash` is SHA-256 of the sorted list of those relative paths and each file's full SHA-256 digest. Store the reviewer result and the build alongside them. A missing or mismatched hash expires only that item. Changing one fleet's portrait or report leaves every other item's receipt byte-identical. Refuse item receipts that carry a global root. The combined collage and interactive report are separate derived items whose receipts bind the specific inputs they render; regenerating them does not rewrite contributor receipts. The manifest remains a deterministic data list, and any diagnostic aggregate hash must not be used to validate items.
2. **Decision owners and writers.** Register canonical ID assignment, item hashing and receipt validity, duplicate-seat handling, and privacy decisions as single owners in `exo-state/decision-owners.json`. The kit's decision-owner scanner reads only JS/TS files, so either implement those decisions in JS/TS and call them from the builder, or add a Python equivalent; leaving the builder as Python and merely listing it would not enforce anything. Complement that with a write-ownership check: Blaze SC writes only root `members/` and `images/`, `voice` coordinates writes only under `xray-fleet/`, and Arch1 writes only under `arch1/`, all beneath `reports/eoy-2026/`. One designated Forge builder writes the combined manifest, collage, and report. Critic owns review verdicts. Check each incoming commit's changed paths against the submitting fleet.
3. **Commit-range secrets and privacy before publishing.** Each fleet runs `secret-scan.mjs --range <base>..<head>` **before pushing**, because `0xRayAI/xray` is public and removing a pushed secret does not remove it from history. The receiver reruns the scan from the trusted base over every incoming fleet commit, and also scans local uncommitted inputs before building. Extend the kit rules for Amalgamation: detect bare 64-hex seat keys while allowing labeled digest fields such as `sha256`, and reject `.key`, `.pem`, and other secret files; the current kit's forbidden-file check covers only env files. Add a privacy gate over the same commit range that rejects `repos-index.json` and `repos-index.md` (even if added and later deleted), private-repository inventories, personal details, client information, and absolute local paths. Review images and media before publishing, since the text scanner skips them. Keep allowlists in the trusted base. Any hit exits non-zero before any combined output is written.
4. **Runnable break-it probes.** Put text-based cases in `exo-state/probes.json`. The existing harness only edits, appends, or creates files and does not commit, create symlinks, or write binary data, so run the remaining cases through a committed test fixture command used as the probe's gate or extend the harness. Each case must pass on a clean fixture, fail on the deliberate break with the specific reason, and leave no combined output:
   - **Secret leak:** commit a generated fake token and remove it in a second commit; the range scan must report that secret. Separately reject a local-only repository index.
   - **Symlink escape:** point an input symlink outside the root; validation must reject the path.
   - **Corrupt image:** replace a portrait with truncated image data; validation must name that file.
   - **Unbadged seat collision:** use the same seat slug in two fleets and remove a fleet badge or duplicate a full `fleet:seat` ID; validation must fail. Correctly badged cross-fleet seats remain valid as distinct items.
   - **Receipt expiry:** changing one item's report or artifact expires that item only; an unrelated item stays valid.
   - **Ownership:** a fleet writing another fleet's drop directory, or a second writer producing the combined output, fails.
   Generate fake secrets at test time so the fixtures themselves do not trip the range scan. Rerun all probes whenever these gates change.
5. **Release gate.** Reuse the trusted `run-suite` and `merge-guard` flow for Amalgamation PRs, then require Critic's exact-SHA PASS. Merging to `main` and publishing remain separate decisions.
