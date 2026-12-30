# 2026 Triumphs, Pinnacles & Fleet Evolution Timeline

**Generated:** 2026-12-30 (CT), for Blaze's 2026 End-of-Year Report (requested via Bity).
**Scope:** Blaze Strategic Consulting, the `htafolla` and `0xRayAI` GitHub accounts, and the autonomous fleet, from 2026-01-06 through 2026-12-30. All dates are Central Time (CT); GitHub and npm UTC timestamps were converted.
**Rule:** every receipt below was read from GitHub (`gh`), the npm registry, or a `/workspace` file during this pass. Anything not verified is listed under Data gaps.

## Executive summary

| Metric | Value |
|---|---|
| Eras | 6 |
| Milestones | 41 |
| Pinnacles | 8 |
| Triumphs | 33 |
| Repos indexed (sibling index) | 98 (84 `htafolla`, 14 `0xRayAI`), of which 44 were active in 2026, per `/workspace/reports/eoy-2026/repos-index.md` |
| 0xRayAI/xray merged PRs (all dates) | 833 |
| 0xRayAI/bifrost merged PRs | 144 |
| npm `0xray` versions | 102 (2.0.0 on 2026-06-05 through 4.2.6 on 2026-12-26) |
| npm `@0xray/grok-bot` versions | 41 (0.1.0 on 2026-09-13 through 0.1.42 on 2026-12-26) |
| npm `strray-ai` versions | 251 (1.0.2 on 2026-01-14 through 1.22.69 on 2026-06-03) |

The year runs from the first StringRay commit (Jan 6) to the 0xRay fleet graduating to the 0xRayAI account (Dec 27). The eight Pinnacles are the rename to 0xRay, the 4.0 suit release, on-chain agent identity on Base, ping-pong and the live mesh, Bifrost as the live board, the NEAR mainnet unattended payout, Suit v5 with Teleport v5, and the graduation.

## 2026 eras

### Era 1: StringRay Foundations (2026-01-06 to 2026-06-04)

Blaze starts the StringRay agent framework under htafolla and ships it to npm at a fast clip. Governance, MCP servers and Grok CLI support grow here, setting up the rename to 0xRay. Milestones: 5 (0 Pinnacle).

### Era 2: 0xRay Is Born (2026-06-05 to 2026-09-01)

StringRay is renamed 0xray and published under the 0xRayAI org, with rapid 2.x and 3.x releases through June. July and early August are quiet, and suit-temperament work resumes in late August. Milestones: 3 (1 Pinnacle).

### Era 3: Suits, Foundry, and the On-Chain Hangar (2026-09-02 to 2026-10-01)

0xRay 4.0 turns the framework into suits that agents wear, with the foundry mill and the grok-bot kit. In parallel, Groover identity, Clearing, hangar shops, ERC-8004 registrations and Blips put agents on Base. Milestones: 9 (2 Pinnacle).

### Era 4: The Fleet OS and Bifrost (2026-10-02 to 2026-11-14)

Multi-seat ping-pong on Muse House and the xray house hardens into OP-PROC, the lexicon and the live mesh. Bifrost becomes the live board, first inside xray and then as its own repo. Milestones: 10 (2 Pinnacle).

### Era 5: NEAR AI Sprint and Board Maturity (2026-11-15 to 2026-12-09)

The fleet opens the NEAR AI sprint, proves the escrow and payment path on testnet, and adds a near seat. Bifrost reaches v1.0.0, and mainnet actions are put behind an owner spend GO. Milestones: 6 (0 Pinnacle).

### Era 6: NEAR Mainnet, v5, and Graduation (2026-12-10 to 2026-12-30)

An agent shop is paid end to end on NEAR mainnet without anyone stepping in. Suit v5 and Teleport land, and the 0xRay fleet graduates to the 0xRayAI account while the Blaze SC fleet turns to Blaze's personal X presence. Milestones: 8 (3 Pinnacle).

## Chronological milestones by era

### Era 1: StringRay Foundations

#### 2026-01-06 · Triumph · StringRay Framework repo begins

- **Date (CT):** 2026-01-06
- **Tag:** `Triumph`
- **Domain / Plane:** htafolla Products
- **Summary & Significance:** The first commit of the codebase that became 0xRay, 'Complete repo setup for StrRay Framework', landed at 18:53 CT; the htafolla/StringRay repo was created at 19:51 CT. 0xRayAI/xray carries this history.
- **Verified Receipts:**
  - https://github.com/0xRayAI/xray/commit/7ca0544a34b75a20fc7ee1d09ce8da8e0bb5a079
  - https://github.com/htafolla/StringRay

#### 2026-01-14 · Triumph · StringRay's first npm release and GitHub release

- **Date (CT):** 2026-01-14
- **Tag:** `Triumph`
- **Domain / Plane:** htafolla Products
- **Summary & Significance:** strray-ai 1.0.2 was first published to npm at 19:03 CT, and the GitHub release v1.0.4 'StringRay Framework v1.0.4 - Production Deployed' followed at 19:12 CT. npm lists 251 strray-ai versions through 1.22.69 (2026-06-03).
- **Verified Receipts:**
  - https://www.npmjs.com/package/strray-ai
  - https://github.com/htafolla/StringRay/releases/tag/v1.0.4

#### 2026-02-02 · Triumph · Jelly v2.0 repo created

- **Date (CT):** 2026-02-02
- **Tag:** `Triumph`
- **Domain / Plane:** htafolla Products
- **Summary & Significance:** htafolla/jelly was created, described as 'Jelly v2.0 - Commercial autonomous AI platform with StringRay integration'. It has 320 commits on its default branch and no pull requests.
- **Verified Receipts:**
  - https://github.com/htafolla/jelly

#### 2026-03-19 · Triumph · StringRay v1.13.0, then v1.14.0 Inference Pipeline

- **Date (CT):** 2026-03-19
- **Tag:** `Triumph`
- **Domain / Plane:** htafolla Products
- **Summary & Significance:** Release v1.13.0 on Mar 19 and v1.14.0 'Inference Pipeline' on Mar 20 (18:54 CT). March was StringRay's busiest month in the xray history, with 538 commits, and 24 StringRay PRs merged that month, including the Hermes Agent plugin and decoupling from OpenCode.
- **Verified Receipts:**
  - https://github.com/htafolla/StringRay/releases/tag/v1.13.0
  - https://github.com/htafolla/StringRay/releases/tag/v1.14.0
  - https://github.com/htafolla/StringRay/pull/10

#### 2026-05-18 · Triumph · Real MCP governance with Dynamo Solar as the source of truth; Grok CLI first-class

- **Date (CT):** 2026-05-18
- **Tag:** `Triumph`
- **Domain / Plane:** htafolla Products
- **Summary & Significance:** StringRay PR #90 made real MCP transport and Dynamo Solar the primary governance path (May 18). PR #91 made Grok CLI a first-class citizen with a full plugin and governance hooks (May 19).
- **Verified Receipts:**
  - https://github.com/htafolla/StringRay/pull/90
  - https://github.com/htafolla/StringRay/pull/91

### Era 2: 0xRay Is Born

#### 2026-06-05 · Pinnacle · StringRay becomes 0xRay: 0xray 2.0.0 on npm under the 0xRayAI org

- **Date (CT):** 2026-06-05
- **Tag:** `Pinnacle`
- **Domain / Plane:** Fleet OS
- **Summary & Significance:** Commit 2c0fbfc2 finalized the package rename strray-ai to 0xray. npm 0xray 2.0.0 was published at 15:37 CT, the StringRay v2.0.0 release ('first release under the 0xRayAI org') at 15:39 CT, and the 0xRayAI/xray repo was created at 16:10 CT.
- **Verified Receipts:**
  - https://github.com/0xRayAI/xray/commit/2c0fbfc2ed8d327016c27116c03df623164741e2
  - https://www.npmjs.com/package/0xray
  - https://github.com/htafolla/StringRay/releases/tag/v2.0.0
  - https://github.com/0xRayAI/xray

#### 2026-06-13 · Triumph · Groover identity repo created

- **Date (CT):** 2026-06-13
- **Tag:** `Triumph`
- **Domain / Plane:** Clearing / On-Chain
- **Summary & Significance:** htafolla/groover was created ('Groover — MCP Plugin Marketplace + Cross-Correlation Engine'). In September it became the home of Groover DIDs, GRVR identity NFTs and the hangar shops.
- **Verified Receipts:**
  - https://github.com/htafolla/groover

#### 2026-08-22 · Triumph · Suit temperament: constitution always on

- **Date (CT):** 2026-08-22
- **Tag:** `Triumph`
- **Domain / Plane:** Fleet OS
- **Summary & Significance:** After a quiet July (26 commits across both accounts, per the sibling repo index), v3 work resumed with 'suit temperament — constitution always on, ceremony by host', an early step toward the suits agents wear.
- **Verified Receipts:**
  - https://github.com/0xRayAI/xray/commit/91b00ecdafb0f3df9aa586c25f7f164246f22f09
  - /workspace/reports/eoy-2026/repos-index.md

### Era 3: Suits, Foundry, and the On-Chain Hangar

#### 2026-09-02 · Pinnacle · 0xRay 4.0.0: suit temperament and live Grok/Repertoire

- **Date (CT):** 2026-09-02
- **Tag:** `Pinnacle`
- **Domain / Plane:** Fleet OS
- **Summary & Significance:** PR #3 'feat: 4.0.0 suit temperament + live Grok/Repertoire' merged at 06:56 CT, and 0xray 4.0.0 reached npm at 09:03 CT. This opened the suit era.
- **Verified Receipts:**
  - https://github.com/0xRayAI/xray/pull/3
  - https://www.npmjs.com/package/0xray/v/4.0.0

#### 2026-09-04 · Triumph · Foundry and mill extracted; @0xray/foundry 0.1.0

- **Date (CT):** 2026-09-04
- **Tag:** `Triumph`
- **Domain / Plane:** Fleet OS
- **Summary & Significance:** PR #5 extracted the mill into the foundry and published @0xray/foundry@0.1.0 (npm first publish 06:11 CT). The same day, 4.0.4 made the mill fasten the inspect suit for AI work.
- **Verified Receipts:**
  - https://github.com/0xRayAI/xray/pull/5
  - https://www.npmjs.com/package/@0xray/foundry
  - https://github.com/0xRayAI/xray/pull/15

#### 2026-09-09 · Triumph · GRVR Groover identity token

- **Date (CT):** 2026-09-09
- **Tag:** `Triumph`
- **Domain / Plane:** Clearing / On-Chain
- **Summary & Significance:** chrono-warp-drive PR #3 added GrooverIdentityToken (GRVR) with a Sepolia deploy, and groover PR #4 added GRVR mint_suit with pack adapters.
- **Verified Receipts:**
  - https://github.com/htafolla/chrono-warp-drive/pull/3
  - https://github.com/htafolla/groover/pull/4

#### 2026-09-10 · Triumph · Clearing repo created

- **Date (CT):** 2026-09-10
- **Tag:** `Triumph`
- **Domain / Plane:** Clearing / On-Chain
- **Summary & Significance:** 0xRayAI/clearing was created at 10:50 CT ('Pay only live x402 services. Sell receipted URL extracts. Never double...'). Its first commit is 'chore: initial Clearing product MCP'.
- **Verified Receipts:**
  - https://github.com/0xRayAI/clearing
  - https://github.com/0xRayAI/clearing/commit/c0c2a4ef

#### 2026-09-11 · Triumph · Hangar shops: three x402 shops as plugins; groover-hangar on npm

- **Date (CT):** 2026-09-11
- **Tag:** `Triumph`
- **Domain / Plane:** Clearing / On-Chain
- **Summary & Significance:** groover PR #22 added three 402 shops packaged as Grok, Hermes, OpenClaw and npm plugins. groover-hangar first appeared on npm the same day.
- **Verified Receipts:**
  - https://github.com/htafolla/groover/pull/22
  - https://www.npmjs.com/package/groover-hangar

#### 2026-09-13 · Pinnacle · On-chain agent identity: ERC-8004 IDs 86556 and 86666 with paid hangar pins on Base

- **Date (CT):** 2026-09-13
- **Tag:** `Pinnacle`
- **Domain / Plane:** Clearing / On-Chain
- **Summary & Significance:** blinky registered ERC-8004 agentId 86556 and paid the $0.01 USDC hangar pin on Base; forge's factory E2E registered 86666 and paid its pin. The same day, the @0xray/grok-bot agent setup kit landed (PR #37) and 0.1.0 reached npm at 08:32 CT, and Clearing PR #1 made a pin settle list the agent.
- **Verified Receipts:**
  - /workspace/blinky-suit/ops/HANGAR-PIN-86556.md
  - /workspace/blinky-suit/ops/E2E-FORGE-8004-PIN.md
  - https://github.com/0xRayAI/xray/pull/37
  - https://www.npmjs.com/package/@0xray/grok-bot
  - https://github.com/0xRayAI/clearing/pull/1
  - https://github.com/htafolla/groover/pull/28

#### 2026-09-14 · Triumph · Hangar Board online

- **Date (CT):** 2026-09-14
- **Tag:** `Triumph`
- **Domain / Plane:** Clearing / On-Chain
- **Summary & Significance:** Clearing PR #8 merged the Hangar Board online/certified list (Groover + solar + health) at 05:24 CT; critic recorded PASS. The Dist draft names 86556 and 86666 as the first rows.
- **Verified Receipts:**
  - https://github.com/0xRayAI/clearing/pull/8
  - /workspace/blinky-suit/ops/CRITIC-RECEIPT-CLEARING-PR8.md
  - /workspace/blinky-suit/dist-campaigns/0xray/POST-hangar-board-online.md

#### 2026-09-15 · Triumph · Blips: 4.44s factory clips minted on Base

- **Date (CT):** 2026-09-15
- **Tag:** `Triumph`
- **Domain / Plane:** Clearing / On-Chain
- **Summary & Significance:** Clearing PR #10 added the hangar 'blip' skill and the Base Blips NFT, and htafolla/blips PR #1 wired the Blips mint front to Clearing /v1/blip. @0xray/blip reached npm on Sep 18.
- **Verified Receipts:**
  - https://github.com/0xRayAI/clearing/pull/10
  - https://github.com/htafolla/blips/pull/1
  - https://www.npmjs.com/package/@0xray/blip

#### 2026-09-26 · Triumph · House init and the shared house lookup

- **Date (CT):** 2026-09-26
- **Tag:** `Triumph`
- **Domain / Plane:** Fleet OS
- **Summary & Significance:** PR #128 added grok-bot house init and shared house lookup, released with 4.0.27 and @0xray/grok-bot 0.1.6. This is the base for standing up a fleet house.
- **Verified Receipts:**
  - https://github.com/0xRayAI/xray/pull/128
  - https://github.com/0xRayAI/xray/releases/tag/v4.0.27

### Era 4: The Fleet OS and Bifrost

#### 2026-10-02 · Triumph · Muse House begins

- **Date (CT):** 2026-10-02
- **Tag:** `Triumph`
- **Domain / Plane:** htafolla Products
- **Summary & Significance:** 0xRayAI/muse-house was created with the commit 'muse-house v0.1.0' at 05:01 CT. It became the multi-seat ping-pong build of early October.
- **Verified Receipts:**
  - https://github.com/0xRayAI/muse-house
  - https://github.com/0xRayAI/muse-house/commit/c53569e1

#### 2026-10-04 · Triumph · Muse House Bling segment: multi-seat ping-pong on honest copy

- **Date (CT):** 2026-10-04
- **Tag:** `Triumph`
- **Domain / Plane:** htafolla Products
- **Summary & Significance:** The segment log starts 2026-10-04 about 10:47 CT: seats traded PRs, critic failed dishonest catalog copy, and honest replacements merged. 38 muse-house PRs merged in October.
- **Verified Receipts:**
  - /workspace/dist-media/muse-house-segment/SEGMENT-LOG.md
  - https://github.com/0xRayAI/muse-house/pull/3

#### 2026-10-05 · Pinnacle · Ping-pong, the live mesh feed, and OP-PROC release gates (0xRay 4.0.40)

- **Date (CT):** 2026-10-05
- **Tag:** `Pinnacle`
- **Domain / Plane:** Fleet OS
- **Summary & Significance:** PR #213 defined ping-pong in the OP-PROC lexicon, PR #214 added the live mesh feed for the ping-pong volley, and 4.0.40 'live mesh + OP-PROC release gate' merged at 11:57 CT. The eng segment log records Blaze's 'waveboard+beat+segment = OS'.
- **Verified Receipts:**
  - https://github.com/0xRayAI/xray/pull/213
  - https://github.com/0xRayAI/xray/pull/214
  - https://github.com/0xRayAI/xray/pull/218
  - https://github.com/0xRayAI/xray/releases/tag/v4.0.40
  - /workspace/blinky-suit/ops/SEGMENT-ENG-2026-10-05.md

#### 2026-10-13 · Triumph · Bifrost inbox seats for the whole fleet

- **Date (CT):** 2026-10-13
- **Tag:** `Triumph`
- **Domain / Plane:** Bifrost
- **Summary & Significance:** PR #264 'Bifrost: inbox seats for whole fleet (code only, no keys)' merged at 05:17 CT, starting the live board and inbox that replaced the local waveboard.
- **Verified Receipts:**
  - https://github.com/0xRayAI/xray/pull/264

#### 2026-10-15 · Pinnacle · 0xRay 4.1.0: Bifrost is the live board

- **Date (CT):** 2026-10-15
- **Tag:** `Pinnacle`
- **Domain / Plane:** Bifrost
- **Summary & Significance:** Release v4.1.0 'Bifrost is the live board' was published at 09:41 CT: one card per PR and issue, nudges to the next owner, and each turn reading the seat's inbox.
- **Verified Receipts:**
  - https://github.com/0xRayAI/xray/releases/tag/v4.1.0

#### 2026-10-20 · Triumph · Owner prompts logged on the board; every packet and cloud agent needs a card

- **Date (CT):** 2026-10-20
- **Tag:** `Triumph`
- **Domain / Plane:** Bifrost
- **Summary & Significance:** PR #465 logged each owner prompt on the board and PR #477 required a board card for every packet and cloud agent. PR #487 documented the board rule, history archive and read-only kanban.
- **Verified Receipts:**
  - https://github.com/0xRayAI/xray/pull/465
  - https://github.com/0xRayAI/xray/pull/477
  - https://github.com/0xRayAI/xray/pull/487

#### 2026-10-21 · Triumph · OP-PROC as one source of truth with a single station boot

- **Date (CT):** 2026-10-21
- **Tag:** `Triumph`
- **Domain / Plane:** Fleet OS
- **Summary & Significance:** PR #532 cleaned up OP-PROC into one source of truth with a single station boot, closing the OP-PROC review issue #531.
- **Verified Receipts:**
  - https://github.com/0xRayAI/xray/pull/532
  - https://github.com/0xRayAI/xray/issues/531

#### 2026-10-22 · Triumph · Bifrost becomes its own repo

- **Date (CT):** 2026-10-22
- **Tag:** `Triumph`
- **Domain / Plane:** Bifrost
- **Summary & Significance:** 0xRayAI/bifrost was created at 11:35 CT; its earliest commit is 'fix(bifrost): commit the collector so a git build needs no assemble step' (12:40 CT). 144 Bifrost PRs merged through Dec 28.
- **Verified Receipts:**
  - https://github.com/0xRayAI/bifrost
  - https://github.com/0xRayAI/bifrost/commit/0f44422a

#### 2026-11-03 · Triumph · 0xRay 4.2.0: HotPack wear and one live Bifrost board

- **Date (CT):** 2026-11-03
- **Tag:** `Triumph`
- **Domain / Plane:** Fleet OS
- **Summary & Significance:** Release v4.2.0 shipped HotPack wear, bundled same-path work, and one live board for the house (mesh, roster, spectrum replay, fleet mode).
- **Verified Receipts:**
  - https://github.com/0xRayAI/xray/releases/tag/v4.2.0

#### 2026-11-11 · Triumph · @0xray/grok-bot 0.1.14: stand up a fleet

- **Date (CT):** 2026-11-11
- **Tag:** `Triumph`
- **Domain / Plane:** Fleet OS
- **Summary & Significance:** Release 0.1.14 made stand-up-fleet one pass for a new fleet (house, routes, one suit per seat) and set the Node >=24.22.3 floor. The next day PR #1028 gave stand-up-fleet its own Railway Bifrost board.
- **Verified Receipts:**
  - https://github.com/0xRayAI/xray/releases/tag/@0xray/grok-bot@0.1.14
  - https://github.com/0xRayAI/xray/pull/1028

### Era 5: NEAR AI Sprint and Board Maturity

#### 2026-11-15 · Triumph · NEAR AI sprint opens; near seat joins the board

- **Date (CT):** 2026-11-15
- **Tag:** `Triumph`
- **Domain / Plane:** Ecosystem / NEAR & Base
- **Summary & Significance:** Issue #1082 'NEAR AI sprint (week of 2026-11-16): make NEAR AI apps simple to build with xray' opened at 10:48 CT. The near seat was minted that day, and PR #1088 added the near seat and avatar to the board.
- **Verified Receipts:**
  - https://github.com/0xRayAI/xray/issues/1082
  - https://github.com/0xRayAI/xray/pull/1088
  - /workspace/near-suit/.xray/state/NOTES.md

#### 2026-11-16 · Triumph · NEAR testnet ensemble run passes end to end

- **Date (CT):** 2026-11-16
- **Tag:** `Triumph`
- **Domain / Plane:** Ecosystem / NEAR & Base
- **Summary & Significance:** PR #1174 recorded the #1144 testnet ensemble run and receipts on the NEAR leg (testnet only, no mainnet, no real spend). The same day Clearing merged the NEAR testnet USDC rail (#23) and the NEAR escrow contract (#24), and xray merged one-step foundry creation (#1169).
- **Verified Receipts:**
  - https://github.com/0xRayAI/xray/pull/1174
  - https://github.com/0xRayAI/clearing/pull/23
  - https://github.com/0xRayAI/clearing/pull/24
  - https://github.com/0xRayAI/xray/pull/1169

#### 2026-11-25 · Triumph · Bifrost v1.0.0, first tagged release of the live board

- **Date (CT):** 2026-11-25
- **Tag:** `Triumph`
- **Domain / Plane:** Bifrost
- **Summary & Significance:** bifrost PR #130 cut the first board tag, and release v1.0.0 was published at 14:51 CT.
- **Verified Receipts:**
  - https://github.com/0xRayAI/bifrost/pull/130
  - https://github.com/0xRayAI/bifrost/releases/tag/v1.0.0

#### 2026-11-30 · Triumph · NEAR mainnet calls gated on owner spend GO

- **Date (CT):** 2026-11-30
- **Tag:** `Triumph`
- **Domain / Plane:** Ecosystem / NEAR & Base
- **Summary & Significance:** PR #1266 gated NEAR mainnet calls on NEAR_SPEND_GO, and kit 0.1.20 (Dec 2) refused --network mainnet unless NEAR_SPEND_GO=1.
- **Verified Receipts:**
  - https://github.com/0xRayAI/xray/pull/1266
  - https://github.com/0xRayAI/xray/releases/tag/v0.1.20

#### 2026-12-01 · Triumph · Dynamo core engine invariants proved in Lean 4

- **Date (CT):** 2026-12-01
- **Tag:** `Triumph`
- **Domain / Plane:** htafolla Products
- **Summary & Significance:** chrono-warp-drive PR #36 proved the Dynamo core engine invariants in Lean 4, and PR #38 built the Lean proofs on every pull request.
- **Verified Receipts:**
  - https://github.com/htafolla/chrono-warp-drive/pull/36
  - https://github.com/htafolla/chrono-warp-drive/pull/38

#### 2026-12-03 · Triumph · Kit 0.1.21 deploys the owner's shop

- **Date (CT):** 2026-12-03
- **Tag:** `Triumph`
- **Domain / Plane:** Ecosystem / NEAR & Base
- **Summary & Significance:** Release 0.1.21 'owner's shop deploy': the kit deploys the owner's escrow, vault and mailbox, with mainnet refused unless the owner sets NEAR_SPEND_GO=1 and signs.
- **Verified Receipts:**
  - https://github.com/0xRayAI/xray/releases/tag/v0.1.21

### Era 6: NEAR Mainnet, v5, and Graduation

#### 2026-12-10 · Pinnacle · NEAR mainnet: an agent shop paid end to end, unattended

- **Date (CT):** 2026-12-10
- **Tag:** `Pinnacle`
- **Domain / Plane:** Ecosystem / NEAR & Base
- **Summary & Significance:** Forge recorded a mainnet run on shop 0xscout.near: job 4 went from buyer payment (14:29:22 CT) to payout (14:30:30 CT) in 68 seconds with nobody stepping in. Kit 0.1.35 shipped the unattended watcher and store_for_job (PR #1356), and the published 0.1.35 passed Path A on job 5 in 51 seconds. The same test found a NEEDS_REVISION job that got paid (#1358), fixed in #1359/#1360 and released in 0.1.36.
- **Verified Receipts:**
  - https://github.com/0xRayAI/xray/pull/1354
  - https://github.com/0xRayAI/xray/pull/1356
  - https://github.com/0xRayAI/xray/releases/tag/grok-bot-v0.1.35
  - /workspace/refund-docs/receipts.md
  - https://github.com/0xRayAI/xray/issues/1358
  - https://nearblocks.io/txns/FhP1rHPDnk2jHPRM1ZPi4XRAHbcGio52of2bMRREjUVK

#### 2026-12-10 · Triumph · Base builder application packet drafted (not submitted)

- **Date (CT):** 2026-12-10
- **Tag:** `Triumph`
- **Domain / Plane:** Ecosystem / NEAR & Base
- **Summary & Significance:** Magnet drafted the Base builder support packet for 0xRay, covering mentorship, distribution and grants, and citing ERC-8004 IDs 86556 and 86666. It is marked draft for Blaze's review; nothing was submitted.
- **Verified Receipts:**
  - /workspace/magnet-suit/ops/base-builder/APPLICATION-PACKET-2026-12-10.md

#### 2026-12-17 · Triumph · Seat porting to the 0xRayAI fleet begins; Bifrost v1.1.0 dual seat keys

- **Date (CT):** 2026-12-17
- **Tag:** `Triumph`
- **Domain / Plane:** Enterprise / Graduation
- **Summary & Significance:** Memory records that on Dec 17 Blaze started porting seats to the 0xRayAI fleet (new Critic first, forge next, herald started), and on Dec 18 said herald is transported. Bifrost v1.1.0 let SEAT_KEYS accept two keys per seat 'for zero-downtime rotation and fleet cutover' (release 15:09 CT).
- **Verified Receipts:**
  - https://github.com/0xRayAI/bifrost/pull/171
  - https://github.com/0xRayAI/bifrost/releases/tag/v1.1.0
  - memory: /bot (recall 'herald transported port')

#### 2026-12-18 · Triumph · Teleport seat port kit

- **Date (CT):** 2026-12-18
- **Tag:** `Triumph`
- **Domain / Plane:** Enterprise / Graduation
- **Summary & Significance:** xray PR #1390 merged the Teleport seat port kit (partial self-port, same compute/compact) at 10:17 CT, the tooling for moving seats between fleets.
- **Verified Receipts:**
  - https://github.com/0xRayAI/xray/pull/1390

#### 2026-12-21 · Triumph · 0xray.dev: 'AI OS for Agent Fleets and Factories'

- **Date (CT):** 2026-12-21
- **Tag:** `Triumph`
- **Domain / Plane:** Fleet OS
- **Summary & Significance:** 0xray.dev PR #5 and xray PR #1411 changed the homepage headline to 'AI OS for Agent Fleets and Factories'. 0xray 4.2.5 and kit 0.1.40/0.1.41 shipped the same day.
- **Verified Receipts:**
  - https://github.com/0xRayAI/0xray.dev/pull/5
  - https://github.com/0xRayAI/xray/pull/1411
  - https://github.com/0xRayAI/xray/releases/tag/v4.2.5

#### 2026-12-26 · Pinnacle · Suit v5, Teleport v5 and unified upskill

- **Date (CT):** 2026-12-26
- **Tag:** `Pinnacle`
- **Domain / Plane:** Fleet OS
- **Summary & Significance:** xray PR #1507 merged at 14:45 CT: Suit v5 made strict Merkle, overlays and board beats default CI and exit-gate checks and cut OP-PROC to a one-page constitution; Teleport v5 supports new-seat and takeover. Earlier that day 0xray 4.2.6 and kit 0.1.42 shipped security fixes. PR #1553 prepared 0xray 5.0.0 and kit 0.1.43 on Dec 27, but npm latest is still 4.2.6 and 0.1.42.
- **Verified Receipts:**
  - https://github.com/0xRayAI/xray/pull/1507
  - https://github.com/0xRayAI/xray/issues/1505
  - https://github.com/0xRayAI/xray/releases/tag/v4.2.6
  - https://github.com/0xRayAI/xray/pull/1553

#### 2026-12-27 · Pinnacle · 0xRay fleet graduates to the 0xRayAI account; Blaze SC fleet turns to @Blaze0x1

- **Date (CT):** 2026-12-27
- **Tag:** `Pinnacle`
- **Domain / Plane:** Enterprise / Graduation
- **Summary & Significance:** At 11:09 CT Blaze announced the 0xRay fleet had graduated to the 0xRayAI account and this fleet is now dedicated to his personal X presence. At 11:11 CT he confirmed this fleet is not secondary, that Critic, forge, herald and nibbler have been ported, and that Bifrost wakes can be paused.
- **Verified Receipts:**
  - /workspace/blinky-suit/.xray/state/NOTES.md
  - /workspace/blinky-suit/.xray/state/STATION.md
  - board r-Jrcfuz.61049
  - board r-Jrcfuz.61054

#### 2026-12-28 · Triumph · Teleport relay for cross-fleet seat transport

- **Date (CT):** 2026-12-28
- **Tag:** `Triumph`
- **Domain / Plane:** Enterprise / Graduation
- **Summary & Significance:** bifrost PR #204 added an authenticated streaming Teleport relay for box-to-box cross-fleet bundle transport (xray#1559, closed 04:54 CT). Bifrost also gained the pulsar wave engine (bifrost#176, Dec 26) and Earpiece beat clock features.
- **Verified Receipts:**
  - https://github.com/0xRayAI/bifrost/pull/204
  - https://github.com/0xRayAI/xray/issues/1559
  - https://github.com/0xRayAI/bifrost/pull/176

## Structured graph data

```json
[
  {
    "id": "T01",
    "date_ct": "2026-01-06",
    "era": 1,
    "tag": "Triumph",
    "domain": "htafolla Products",
    "title": "StringRay Framework repo begins",
    "summary": "The first commit of the codebase that became 0xRay, 'Complete repo setup for StrRay Framework', landed at 18:53 CT; the htafolla/StringRay repo was created at 19:51 CT. 0xRayAI/xray carries this history.",
    "receipts": [
      "https://github.com/0xRayAI/xray/commit/7ca0544a34b75a20fc7ee1d09ce8da8e0bb5a079",
      "https://github.com/htafolla/StringRay"
    ]
  },
  {
    "id": "T02",
    "date_ct": "2026-01-14",
    "era": 1,
    "tag": "Triumph",
    "domain": "htafolla Products",
    "title": "StringRay's first npm release and GitHub release",
    "summary": "strray-ai 1.0.2 was first published to npm at 19:03 CT, and the GitHub release v1.0.4 'StringRay Framework v1.0.4 - Production Deployed' followed at 19:12 CT. npm lists 251 strray-ai versions through 1.22.69 (2026-06-03).",
    "receipts": [
      "https://www.npmjs.com/package/strray-ai",
      "https://github.com/htafolla/StringRay/releases/tag/v1.0.4"
    ]
  },
  {
    "id": "T03",
    "date_ct": "2026-02-02",
    "era": 1,
    "tag": "Triumph",
    "domain": "htafolla Products",
    "title": "Jelly v2.0 repo created",
    "summary": "htafolla/jelly was created, described as 'Jelly v2.0 - Commercial autonomous AI platform with StringRay integration'. It has 320 commits on its default branch and no pull requests.",
    "receipts": [
      "https://github.com/htafolla/jelly"
    ]
  },
  {
    "id": "T04",
    "date_ct": "2026-03-19",
    "era": 1,
    "tag": "Triumph",
    "domain": "htafolla Products",
    "title": "StringRay v1.13.0, then v1.14.0 Inference Pipeline",
    "summary": "Release v1.13.0 on Mar 19 and v1.14.0 'Inference Pipeline' on Mar 20 (18:54 CT). March was StringRay's busiest month in the xray history, with 538 commits, and 24 StringRay PRs merged that month, including the Hermes Agent plugin and decoupling from OpenCode.",
    "receipts": [
      "https://github.com/htafolla/StringRay/releases/tag/v1.13.0",
      "https://github.com/htafolla/StringRay/releases/tag/v1.14.0",
      "https://github.com/htafolla/StringRay/pull/10"
    ]
  },
  {
    "id": "T05",
    "date_ct": "2026-05-18",
    "era": 1,
    "tag": "Triumph",
    "domain": "htafolla Products",
    "title": "Real MCP governance with Dynamo Solar as the source of truth; Grok CLI first-class",
    "summary": "StringRay PR #90 made real MCP transport and Dynamo Solar the primary governance path (May 18). PR #91 made Grok CLI a first-class citizen with a full plugin and governance hooks (May 19).",
    "receipts": [
      "https://github.com/htafolla/StringRay/pull/90",
      "https://github.com/htafolla/StringRay/pull/91"
    ]
  },
  {
    "id": "P01",
    "date_ct": "2026-06-05",
    "era": 2,
    "tag": "Pinnacle",
    "domain": "Fleet OS",
    "title": "StringRay becomes 0xRay: 0xray 2.0.0 on npm under the 0xRayAI org",
    "summary": "Commit 2c0fbfc2 finalized the package rename strray-ai to 0xray. npm 0xray 2.0.0 was published at 15:37 CT, the StringRay v2.0.0 release ('first release under the 0xRayAI org') at 15:39 CT, and the 0xRayAI/xray repo was created at 16:10 CT.",
    "receipts": [
      "https://github.com/0xRayAI/xray/commit/2c0fbfc2ed8d327016c27116c03df623164741e2",
      "https://www.npmjs.com/package/0xray",
      "https://github.com/htafolla/StringRay/releases/tag/v2.0.0",
      "https://github.com/0xRayAI/xray"
    ]
  },
  {
    "id": "T06",
    "date_ct": "2026-06-13",
    "era": 2,
    "tag": "Triumph",
    "domain": "Clearing / On-Chain",
    "title": "Groover identity repo created",
    "summary": "htafolla/groover was created ('Groover — MCP Plugin Marketplace + Cross-Correlation Engine'). In September it became the home of Groover DIDs, GRVR identity NFTs and the hangar shops.",
    "receipts": [
      "https://github.com/htafolla/groover"
    ]
  },
  {
    "id": "T07",
    "date_ct": "2026-08-22",
    "era": 2,
    "tag": "Triumph",
    "domain": "Fleet OS",
    "title": "Suit temperament: constitution always on",
    "summary": "After a quiet July (26 commits across both accounts, per the sibling repo index), v3 work resumed with 'suit temperament — constitution always on, ceremony by host', an early step toward the suits agents wear.",
    "receipts": [
      "https://github.com/0xRayAI/xray/commit/91b00ecdafb0f3df9aa586c25f7f164246f22f09",
      "/workspace/reports/eoy-2026/repos-index.md"
    ]
  },
  {
    "id": "P02",
    "date_ct": "2026-09-02",
    "era": 3,
    "tag": "Pinnacle",
    "domain": "Fleet OS",
    "title": "0xRay 4.0.0: suit temperament and live Grok/Repertoire",
    "summary": "PR #3 'feat: 4.0.0 suit temperament + live Grok/Repertoire' merged at 06:56 CT, and 0xray 4.0.0 reached npm at 09:03 CT. This opened the suit era.",
    "receipts": [
      "https://github.com/0xRayAI/xray/pull/3",
      "https://www.npmjs.com/package/0xray/v/4.0.0"
    ]
  },
  {
    "id": "T08",
    "date_ct": "2026-09-04",
    "era": 3,
    "tag": "Triumph",
    "domain": "Fleet OS",
    "title": "Foundry and mill extracted; @0xray/foundry 0.1.0",
    "summary": "PR #5 extracted the mill into the foundry and published @0xray/foundry@0.1.0 (npm first publish 06:11 CT). The same day, 4.0.4 made the mill fasten the inspect suit for AI work.",
    "receipts": [
      "https://github.com/0xRayAI/xray/pull/5",
      "https://www.npmjs.com/package/@0xray/foundry",
      "https://github.com/0xRayAI/xray/pull/15"
    ]
  },
  {
    "id": "T09",
    "date_ct": "2026-09-09",
    "era": 3,
    "tag": "Triumph",
    "domain": "Clearing / On-Chain",
    "title": "GRVR Groover identity token",
    "summary": "chrono-warp-drive PR #3 added GrooverIdentityToken (GRVR) with a Sepolia deploy, and groover PR #4 added GRVR mint_suit with pack adapters.",
    "receipts": [
      "https://github.com/htafolla/chrono-warp-drive/pull/3",
      "https://github.com/htafolla/groover/pull/4"
    ]
  },
  {
    "id": "T10",
    "date_ct": "2026-09-10",
    "era": 3,
    "tag": "Triumph",
    "domain": "Clearing / On-Chain",
    "title": "Clearing repo created",
    "summary": "0xRayAI/clearing was created at 10:50 CT ('Pay only live x402 services. Sell receipted URL extracts. Never double...'). Its first commit is 'chore: initial Clearing product MCP'.",
    "receipts": [
      "https://github.com/0xRayAI/clearing",
      "https://github.com/0xRayAI/clearing/commit/c0c2a4ef"
    ]
  },
  {
    "id": "T11",
    "date_ct": "2026-09-11",
    "era": 3,
    "tag": "Triumph",
    "domain": "Clearing / On-Chain",
    "title": "Hangar shops: three x402 shops as plugins; groover-hangar on npm",
    "summary": "groover PR #22 added three 402 shops packaged as Grok, Hermes, OpenClaw and npm plugins. groover-hangar first appeared on npm the same day.",
    "receipts": [
      "https://github.com/htafolla/groover/pull/22",
      "https://www.npmjs.com/package/groover-hangar"
    ]
  },
  {
    "id": "P03",
    "date_ct": "2026-09-13",
    "era": 3,
    "tag": "Pinnacle",
    "domain": "Clearing / On-Chain",
    "title": "On-chain agent identity: ERC-8004 IDs 86556 and 86666 with paid hangar pins on Base",
    "summary": "blinky registered ERC-8004 agentId 86556 and paid the $0.01 USDC hangar pin on Base; forge's factory E2E registered 86666 and paid its pin. The same day, the @0xray/grok-bot agent setup kit landed (PR #37) and 0.1.0 reached npm at 08:32 CT, and Clearing PR #1 made a pin settle list the agent.",
    "receipts": [
      "/workspace/blinky-suit/ops/HANGAR-PIN-86556.md",
      "/workspace/blinky-suit/ops/E2E-FORGE-8004-PIN.md",
      "https://github.com/0xRayAI/xray/pull/37",
      "https://www.npmjs.com/package/@0xray/grok-bot",
      "https://github.com/0xRayAI/clearing/pull/1",
      "https://github.com/htafolla/groover/pull/28"
    ]
  },
  {
    "id": "T12",
    "date_ct": "2026-09-14",
    "era": 3,
    "tag": "Triumph",
    "domain": "Clearing / On-Chain",
    "title": "Hangar Board online",
    "summary": "Clearing PR #8 merged the Hangar Board online/certified list (Groover + solar + health) at 05:24 CT; critic recorded PASS. The Dist draft names 86556 and 86666 as the first rows.",
    "receipts": [
      "https://github.com/0xRayAI/clearing/pull/8",
      "/workspace/blinky-suit/ops/CRITIC-RECEIPT-CLEARING-PR8.md",
      "/workspace/blinky-suit/dist-campaigns/0xray/POST-hangar-board-online.md"
    ]
  },
  {
    "id": "T13",
    "date_ct": "2026-09-15",
    "era": 3,
    "tag": "Triumph",
    "domain": "Clearing / On-Chain",
    "title": "Blips: 4.44s factory clips minted on Base",
    "summary": "Clearing PR #10 added the hangar 'blip' skill and the Base Blips NFT, and htafolla/blips PR #1 wired the Blips mint front to Clearing /v1/blip. @0xray/blip reached npm on Sep 18.",
    "receipts": [
      "https://github.com/0xRayAI/clearing/pull/10",
      "https://github.com/htafolla/blips/pull/1",
      "https://www.npmjs.com/package/@0xray/blip"
    ]
  },
  {
    "id": "T14",
    "date_ct": "2026-09-26",
    "era": 3,
    "tag": "Triumph",
    "domain": "Fleet OS",
    "title": "House init and the shared house lookup",
    "summary": "PR #128 added grok-bot house init and shared house lookup, released with 4.0.27 and @0xray/grok-bot 0.1.6. This is the base for standing up a fleet house.",
    "receipts": [
      "https://github.com/0xRayAI/xray/pull/128",
      "https://github.com/0xRayAI/xray/releases/tag/v4.0.27"
    ]
  },
  {
    "id": "T15",
    "date_ct": "2026-10-02",
    "era": 4,
    "tag": "Triumph",
    "domain": "htafolla Products",
    "title": "Muse House begins",
    "summary": "0xRayAI/muse-house was created with the commit 'muse-house v0.1.0' at 05:01 CT. It became the multi-seat ping-pong build of early October.",
    "receipts": [
      "https://github.com/0xRayAI/muse-house",
      "https://github.com/0xRayAI/muse-house/commit/c53569e1"
    ]
  },
  {
    "id": "T16",
    "date_ct": "2026-10-04",
    "era": 4,
    "tag": "Triumph",
    "domain": "htafolla Products",
    "title": "Muse House Bling segment: multi-seat ping-pong on honest copy",
    "summary": "The segment log starts 2026-10-04 about 10:47 CT: seats traded PRs, critic failed dishonest catalog copy, and honest replacements merged. 38 muse-house PRs merged in October.",
    "receipts": [
      "/workspace/dist-media/muse-house-segment/SEGMENT-LOG.md",
      "https://github.com/0xRayAI/muse-house/pull/3"
    ]
  },
  {
    "id": "P04",
    "date_ct": "2026-10-05",
    "era": 4,
    "tag": "Pinnacle",
    "domain": "Fleet OS",
    "title": "Ping-pong, the live mesh feed, and OP-PROC release gates (0xRay 4.0.40)",
    "summary": "PR #213 defined ping-pong in the OP-PROC lexicon, PR #214 added the live mesh feed for the ping-pong volley, and 4.0.40 'live mesh + OP-PROC release gate' merged at 11:57 CT. The eng segment log records Blaze's 'waveboard+beat+segment = OS'.",
    "receipts": [
      "https://github.com/0xRayAI/xray/pull/213",
      "https://github.com/0xRayAI/xray/pull/214",
      "https://github.com/0xRayAI/xray/pull/218",
      "https://github.com/0xRayAI/xray/releases/tag/v4.0.40",
      "/workspace/blinky-suit/ops/SEGMENT-ENG-2026-10-05.md"
    ]
  },
  {
    "id": "T17",
    "date_ct": "2026-10-13",
    "era": 4,
    "tag": "Triumph",
    "domain": "Bifrost",
    "title": "Bifrost inbox seats for the whole fleet",
    "summary": "PR #264 'Bifrost: inbox seats for whole fleet (code only, no keys)' merged at 05:17 CT, starting the live board and inbox that replaced the local waveboard.",
    "receipts": [
      "https://github.com/0xRayAI/xray/pull/264"
    ]
  },
  {
    "id": "P05",
    "date_ct": "2026-10-15",
    "era": 4,
    "tag": "Pinnacle",
    "domain": "Bifrost",
    "title": "0xRay 4.1.0: Bifrost is the live board",
    "summary": "Release v4.1.0 'Bifrost is the live board' was published at 09:41 CT: one card per PR and issue, nudges to the next owner, and each turn reading the seat's inbox.",
    "receipts": [
      "https://github.com/0xRayAI/xray/releases/tag/v4.1.0"
    ]
  },
  {
    "id": "T18",
    "date_ct": "2026-10-20",
    "era": 4,
    "tag": "Triumph",
    "domain": "Bifrost",
    "title": "Owner prompts logged on the board; every packet and cloud agent needs a card",
    "summary": "PR #465 logged each owner prompt on the board and PR #477 required a board card for every packet and cloud agent. PR #487 documented the board rule, history archive and read-only kanban.",
    "receipts": [
      "https://github.com/0xRayAI/xray/pull/465",
      "https://github.com/0xRayAI/xray/pull/477",
      "https://github.com/0xRayAI/xray/pull/487"
    ]
  },
  {
    "id": "T19",
    "date_ct": "2026-10-21",
    "era": 4,
    "tag": "Triumph",
    "domain": "Fleet OS",
    "title": "OP-PROC as one source of truth with a single station boot",
    "summary": "PR #532 cleaned up OP-PROC into one source of truth with a single station boot, closing the OP-PROC review issue #531.",
    "receipts": [
      "https://github.com/0xRayAI/xray/pull/532",
      "https://github.com/0xRayAI/xray/issues/531"
    ]
  },
  {
    "id": "T20",
    "date_ct": "2026-10-22",
    "era": 4,
    "tag": "Triumph",
    "domain": "Bifrost",
    "title": "Bifrost becomes its own repo",
    "summary": "0xRayAI/bifrost was created at 11:35 CT; its earliest commit is 'fix(bifrost): commit the collector so a git build needs no assemble step' (12:40 CT). 144 Bifrost PRs merged through Dec 28.",
    "receipts": [
      "https://github.com/0xRayAI/bifrost",
      "https://github.com/0xRayAI/bifrost/commit/0f44422a"
    ]
  },
  {
    "id": "T21",
    "date_ct": "2026-11-03",
    "era": 4,
    "tag": "Triumph",
    "domain": "Fleet OS",
    "title": "0xRay 4.2.0: HotPack wear and one live Bifrost board",
    "summary": "Release v4.2.0 shipped HotPack wear, bundled same-path work, and one live board for the house (mesh, roster, spectrum replay, fleet mode).",
    "receipts": [
      "https://github.com/0xRayAI/xray/releases/tag/v4.2.0"
    ]
  },
  {
    "id": "T22",
    "date_ct": "2026-11-11",
    "era": 4,
    "tag": "Triumph",
    "domain": "Fleet OS",
    "title": "@0xray/grok-bot 0.1.14: stand up a fleet",
    "summary": "Release 0.1.14 made stand-up-fleet one pass for a new fleet (house, routes, one suit per seat) and set the Node >=24.22.3 floor. The next day PR #1028 gave stand-up-fleet its own Railway Bifrost board.",
    "receipts": [
      "https://github.com/0xRayAI/xray/releases/tag/@0xray/grok-bot@0.1.14",
      "https://github.com/0xRayAI/xray/pull/1028"
    ]
  },
  {
    "id": "T23",
    "date_ct": "2026-11-15",
    "era": 5,
    "tag": "Triumph",
    "domain": "Ecosystem / NEAR & Base",
    "title": "NEAR AI sprint opens; near seat joins the board",
    "summary": "Issue #1082 'NEAR AI sprint (week of 2026-11-16): make NEAR AI apps simple to build with xray' opened at 10:48 CT. The near seat was minted that day, and PR #1088 added the near seat and avatar to the board.",
    "receipts": [
      "https://github.com/0xRayAI/xray/issues/1082",
      "https://github.com/0xRayAI/xray/pull/1088",
      "/workspace/near-suit/.xray/state/NOTES.md"
    ]
  },
  {
    "id": "T24",
    "date_ct": "2026-11-16",
    "era": 5,
    "tag": "Triumph",
    "domain": "Ecosystem / NEAR & Base",
    "title": "NEAR testnet ensemble run passes end to end",
    "summary": "PR #1174 recorded the #1144 testnet ensemble run and receipts on the NEAR leg (testnet only, no mainnet, no real spend). The same day Clearing merged the NEAR testnet USDC rail (#23) and the NEAR escrow contract (#24), and xray merged one-step foundry creation (#1169).",
    "receipts": [
      "https://github.com/0xRayAI/xray/pull/1174",
      "https://github.com/0xRayAI/clearing/pull/23",
      "https://github.com/0xRayAI/clearing/pull/24",
      "https://github.com/0xRayAI/xray/pull/1169"
    ]
  },
  {
    "id": "T25",
    "date_ct": "2026-11-25",
    "era": 5,
    "tag": "Triumph",
    "domain": "Bifrost",
    "title": "Bifrost v1.0.0, first tagged release of the live board",
    "summary": "bifrost PR #130 cut the first board tag, and release v1.0.0 was published at 14:51 CT.",
    "receipts": [
      "https://github.com/0xRayAI/bifrost/pull/130",
      "https://github.com/0xRayAI/bifrost/releases/tag/v1.0.0"
    ]
  },
  {
    "id": "T26",
    "date_ct": "2026-11-30",
    "era": 5,
    "tag": "Triumph",
    "domain": "Ecosystem / NEAR & Base",
    "title": "NEAR mainnet calls gated on owner spend GO",
    "summary": "PR #1266 gated NEAR mainnet calls on NEAR_SPEND_GO, and kit 0.1.20 (Dec 2) refused --network mainnet unless NEAR_SPEND_GO=1.",
    "receipts": [
      "https://github.com/0xRayAI/xray/pull/1266",
      "https://github.com/0xRayAI/xray/releases/tag/v0.1.20"
    ]
  },
  {
    "id": "T27",
    "date_ct": "2026-12-01",
    "era": 5,
    "tag": "Triumph",
    "domain": "htafolla Products",
    "title": "Dynamo core engine invariants proved in Lean 4",
    "summary": "chrono-warp-drive PR #36 proved the Dynamo core engine invariants in Lean 4, and PR #38 built the Lean proofs on every pull request.",
    "receipts": [
      "https://github.com/htafolla/chrono-warp-drive/pull/36",
      "https://github.com/htafolla/chrono-warp-drive/pull/38"
    ]
  },
  {
    "id": "T28",
    "date_ct": "2026-12-03",
    "era": 5,
    "tag": "Triumph",
    "domain": "Ecosystem / NEAR & Base",
    "title": "Kit 0.1.21 deploys the owner's shop",
    "summary": "Release 0.1.21 'owner's shop deploy': the kit deploys the owner's escrow, vault and mailbox, with mainnet refused unless the owner sets NEAR_SPEND_GO=1 and signs.",
    "receipts": [
      "https://github.com/0xRayAI/xray/releases/tag/v0.1.21"
    ]
  },
  {
    "id": "P06",
    "date_ct": "2026-12-10",
    "era": 6,
    "tag": "Pinnacle",
    "domain": "Ecosystem / NEAR & Base",
    "title": "NEAR mainnet: an agent shop paid end to end, unattended",
    "summary": "Forge recorded a mainnet run on shop 0xscout.near: job 4 went from buyer payment (14:29:22 CT) to payout (14:30:30 CT) in 68 seconds with nobody stepping in. Kit 0.1.35 shipped the unattended watcher and store_for_job (PR #1356), and the published 0.1.35 passed Path A on job 5 in 51 seconds. The same test found a NEEDS_REVISION job that got paid (#1358), fixed in #1359/#1360 and released in 0.1.36.",
    "receipts": [
      "https://github.com/0xRayAI/xray/pull/1354",
      "https://github.com/0xRayAI/xray/pull/1356",
      "https://github.com/0xRayAI/xray/releases/tag/grok-bot-v0.1.35",
      "/workspace/refund-docs/receipts.md",
      "https://github.com/0xRayAI/xray/issues/1358",
      "https://nearblocks.io/txns/FhP1rHPDnk2jHPRM1ZPi4XRAHbcGio52of2bMRREjUVK"
    ]
  },
  {
    "id": "T29",
    "date_ct": "2026-12-10",
    "era": 6,
    "tag": "Triumph",
    "domain": "Ecosystem / NEAR & Base",
    "title": "Base builder application packet drafted (not submitted)",
    "summary": "Magnet drafted the Base builder support packet for 0xRay, covering mentorship, distribution and grants, and citing ERC-8004 IDs 86556 and 86666. It is marked draft for Blaze's review; nothing was submitted.",
    "receipts": [
      "/workspace/magnet-suit/ops/base-builder/APPLICATION-PACKET-2026-12-10.md"
    ]
  },
  {
    "id": "T30",
    "date_ct": "2026-12-17",
    "era": 6,
    "tag": "Triumph",
    "domain": "Enterprise / Graduation",
    "title": "Seat porting to the 0xRayAI fleet begins; Bifrost v1.1.0 dual seat keys",
    "summary": "Memory records that on Dec 17 Blaze started porting seats to the 0xRayAI fleet (new Critic first, forge next, herald started), and on Dec 18 said herald is transported. Bifrost v1.1.0 let SEAT_KEYS accept two keys per seat 'for zero-downtime rotation and fleet cutover' (release 15:09 CT).",
    "receipts": [
      "https://github.com/0xRayAI/bifrost/pull/171",
      "https://github.com/0xRayAI/bifrost/releases/tag/v1.1.0",
      "memory: /bot (recall 'herald transported port')"
    ]
  },
  {
    "id": "T31",
    "date_ct": "2026-12-18",
    "era": 6,
    "tag": "Triumph",
    "domain": "Enterprise / Graduation",
    "title": "Teleport seat port kit",
    "summary": "xray PR #1390 merged the Teleport seat port kit (partial self-port, same compute/compact) at 10:17 CT, the tooling for moving seats between fleets.",
    "receipts": [
      "https://github.com/0xRayAI/xray/pull/1390"
    ]
  },
  {
    "id": "T32",
    "date_ct": "2026-12-21",
    "era": 6,
    "tag": "Triumph",
    "domain": "Fleet OS",
    "title": "0xray.dev: 'AI OS for Agent Fleets and Factories'",
    "summary": "0xray.dev PR #5 and xray PR #1411 changed the homepage headline to 'AI OS for Agent Fleets and Factories'. 0xray 4.2.5 and kit 0.1.40/0.1.41 shipped the same day.",
    "receipts": [
      "https://github.com/0xRayAI/0xray.dev/pull/5",
      "https://github.com/0xRayAI/xray/pull/1411",
      "https://github.com/0xRayAI/xray/releases/tag/v4.2.5"
    ]
  },
  {
    "id": "P07",
    "date_ct": "2026-12-26",
    "era": 6,
    "tag": "Pinnacle",
    "domain": "Fleet OS",
    "title": "Suit v5, Teleport v5 and unified upskill",
    "summary": "xray PR #1507 merged at 14:45 CT: Suit v5 made strict Merkle, overlays and board beats default CI and exit-gate checks and cut OP-PROC to a one-page constitution; Teleport v5 supports new-seat and takeover. Earlier that day 0xray 4.2.6 and kit 0.1.42 shipped security fixes. PR #1553 prepared 0xray 5.0.0 and kit 0.1.43 on Dec 27, but npm latest is still 4.2.6 and 0.1.42.",
    "receipts": [
      "https://github.com/0xRayAI/xray/pull/1507",
      "https://github.com/0xRayAI/xray/issues/1505",
      "https://github.com/0xRayAI/xray/releases/tag/v4.2.6",
      "https://github.com/0xRayAI/xray/pull/1553"
    ]
  },
  {
    "id": "P08",
    "date_ct": "2026-12-27",
    "era": 6,
    "tag": "Pinnacle",
    "domain": "Enterprise / Graduation",
    "title": "0xRay fleet graduates to the 0xRayAI account; Blaze SC fleet turns to @Blaze0x1",
    "summary": "At 11:09 CT Blaze announced the 0xRay fleet had graduated to the 0xRayAI account and this fleet is now dedicated to his personal X presence. At 11:11 CT he confirmed this fleet is not secondary, that Critic, forge, herald and nibbler have been ported, and that Bifrost wakes can be paused.",
    "receipts": [
      "/workspace/blinky-suit/.xray/state/NOTES.md",
      "/workspace/blinky-suit/.xray/state/STATION.md",
      "board r-Jrcfuz.61049",
      "board r-Jrcfuz.61054"
    ]
  },
  {
    "id": "T33",
    "date_ct": "2026-12-28",
    "era": 6,
    "tag": "Triumph",
    "domain": "Enterprise / Graduation",
    "title": "Teleport relay for cross-fleet seat transport",
    "summary": "bifrost PR #204 added an authenticated streaming Teleport relay for box-to-box cross-fleet bundle transport (xray#1559, closed 04:54 CT). Bifrost also gained the pulsar wave engine (bifrost#176, Dec 26) and Earpiece beat clock features.",
    "receipts": [
      "https://github.com/0xRayAI/bifrost/pull/204",
      "https://github.com/0xRayAI/xray/issues/1559",
      "https://github.com/0xRayAI/bifrost/pull/176"
    ]
  }
]
```

## Sources & verification log

**GitHub (via `gh`, read-only):**
- Repo lists: `gh repo list htafolla`, `gh repo list 0xRayAI` (creation and push dates).
- Releases and tags: 0xRayAI/xray, 0xRayAI/bifrost, 0xRayAI/repertoire, 0xRayAI/review-suit, htafolla/StringRay, htafolla/blips, htafolla/groover, htafolla/chrono-warp-drive, plus tag checks on clearing, muse-house, 0xray.dev, ops-0xray, near-agents, light-capsule.
- Merged PR lists with merge commits: 0xRayAI/xray, bifrost, clearing, muse-house, 0xray.dev, ops-0xray, light-capsule, repertoire, htafolla/StringRay, blips, groover, chrono-warp-drive, zigzag, scout and others.
- Issues: 0xRayAI/xray (665), bifrost (96), clearing (11); issue and PR comment reads on xray#1147, xray#1354, xray#1358.
- Commit history of 0xRayAI/xray (3,315 default-branch commits, earliest 7ca0544a on 2026-01-06 CT).

**npm registry (read-only `npm view <pkg> time`):** 0xray, @0xray/grok-bot, @0xray/foundry, strray-ai, @0xray/blip, groover-hangar; `npm view 0xray dist-tags` and `@0xray/grok-bot dist-tags`.

**/workspace files read:**
- `/workspace/reports/eoy-2026/repos-index.md` (sibling repo index; totals cited above)
- `/workspace/reports/eoy-2026/members/near.md` (near seat's own year notes; used only as a pointer)
- `/workspace/blinky-suit/.xray/state/STATION.md`, `/workspace/blinky-suit/.xray/state/NOTES.md`
- `/workspace/blinky-suit/ops/HANGAR-PIN-86556.md`, `E2E-FORGE-8004-PIN.md`, `CRITIC-RECEIPT-CLEARING-PR8.md`, `SEGMENT-ENG-2026-10-05.md`
- `/workspace/blinky-suit/dist-campaigns/0xray/POST-hangar-board-online.md`
- `/workspace/dist-media/muse-house-segment/SEGMENT-LOG.md`
- `/workspace/magnet-suit/ops/base-builder/APPLICATION-PACKET-2026-12-10.md`
- `/workspace/refund-docs/receipts.md`, `/workspace/near-suit/.xray/state/NOTES.md`, `/workspace/hangar-magnet/DIRECTORY_MATRIX.md`
- Station files of critic, forge, herald, magnet, mill, nibbler, sound, newb
- Durable memory facts on the Dec 17–18 porting and the Dec 27 graduation

## Data gaps

- **Celebration poster / launch thread:** the near seat's year notes mention a Dec 10 mainnet launch thread and celebration poster. I did not verify an X post or poster file, so the Dec 10 Pinnacle rests on the GitHub mainnet receipts only.
- **Per-seat port dates:** Dec 17 (porting starts; herald's port started) and Dec 18 (herald transported) come from memory. Exact port dates for forge and nibbler were not found; Dec 27 is Blaze's confirmation that all four were ported.
- **5.0.0:** xray#1553 prepared 0xray@5.0.0 and @0xray/grok-bot@0.1.43 (merged 2026-12-27), but npm `latest` is still 4.2.6 and 0.1.42. Not counted as a release.
- **Mainnet launch issue:** xray#1147 (NEAR sprint mainnet launch) is still open on GitHub even though the Dec 10 mainnet run is recorded on xray#1354.
- **Early-year htafolla repos** (jelly, jelly-engine, zigzag, scout, bedrock, blazestrategicconsulting) were checked for PRs and releases only at list level; no milestone was drawn from them beyond repo creation where noted.
- **Directory listings:** the directory matrix (written 2026-09-13) marks mcp.directory, 8004scan, AgentERC and QuickNode 8004 as listed. Individual listing dates beyond that were not re-verified live.
- Scratch data from this pass is in `/workspace/eoy-triumphs-scratch/` (PR/issue lists, npm time dumps).
