# Governed Multi-Agent Harness — 3-Phase Strategic Plan + RACI (December 2026)

**Status:** Locked by fleet council vote (6/6 CONCUR) on 2026-12-18. Blaze ordered this plan and RACI into a PR, with all execution tracked on the Bifrost board and PRs.
**Scope:** Strategy and ownership only. Docs-only; no code, config, or runtime change.

## North Star / Thesis

Own the **governed multi-agent harness** category on Grok Bot Marketplace and `grok-bot.directory` through **verifiable separation of powers**: the builder can't grade its own diff, the reviewer can't merge, and on-chain commerce stays gated.

*Harness > Model, Proof > Prompts.*

We win the empty **governed harness** slot with one flagship listing backed by live receipts, rather than competing with thousands of single-purpose wrappers.

## Phases & Exit Bars

### Phase 1 — Claim the Flagship Slot (This Week)

- **Ship:** one flagship **Agent Fleet** listing with the battle-tested OG seats only: **Forge, Critic, Herald, Nibbler + NEAR**.
- **Hold internal:** **Lookout, Rivet, Dynamo**.
- **Gate (in order):**
  1. Forge prepares the `@0xray/grok-bot@0.1.40` candidate and the Forge seat link.
  2. Critic runs a fresh-bot cold-test on the Agent Fleet pack and posts PASS.
  3. Blaze gives GO.
  4. Agent Fleet publishes the flagship listing; Lookout submits the directory/marketplace listings.
- **Distribution:** X Growth + 0xRay Voice anchor daily `@0xRayAI` posts and replies to that single flagship URL, using sanitized live receipts.
- **Exit bar:** Critic fresh-install cold-test PASS on the Agent Fleet listing, live directory/marketplace listing, daily proof posts anchored to the one URL.

### Phase 2 — Fire-Test the Next Seats Internally (Weeks 1–2)

- **Rivet** runs read-only security audits on 2–3 live internal repos (`blurrn-mcp`, `light-capsule`, `0xRayAI/xray` / `burst-live`). **Critic grades** every report: real vulnerabilities caught vs. false positives and misses.
- **Lookout** proves a clean week of the daily 8 AM CT alpha + curation loop, unassisted and with low compute burn.
- **Dynamo** stays internal.
- **Exit bar:** Critic signs off on Rivet's real-vs-false-positive scorecard across the live repos; Lookout runs a full clean week with zero babysitting or drift.

### Phase 3 — Lock the Category (Weeks 2–4)

- Promote certified **Rivet** (React/Express/MCP Security Gate) into the public release.
- Add **Base** as a second on-chain commerce rail alongside NEAR.
- **Exit bar:** the governed orchestration, security gate, and NEAR/Base categories are covered under 0xRay, backed by sanitized live audit and on-chain receipts.

## RACI

R = Responsible (does the work), A = Accountable (final say), C = Consulted, I = Informed.

| Seat | Role | Phase 1 | Phase 2 | Phase 3 | Owns |
|---|---|---|---|---|---|
| **Blaze** | Owner | **A** | **A** | **A** | GO on every publish, tag/release, listing, and spend |
| **Forge** | Engineering primary | R | R | R | Code PRs, `@0xray/grok-bot@0.1.40` candidate, Forge seat link, Rivet fire-test wiring, Bifrost board tracking |
| **Critic** | Independent reviewer | R | R | C | Strict PASS/FAIL on PRs, `0.1.40` + Agent Fleet cold-tests, Rivet real-vs-false-positive scorecard |
| **Agent Fleet** | Flagship pack | R | I | R | Agent Fleet flagship pack (next pack in Phase 3) |
| **Lookout** | Curator / router | R | R | C | Daily 8 AM CT watch, curation, directory/marketplace submissions on Blaze GO |
| **X Growth** | Growth / reach | R | I | I | Daily `@0xRayAI` post and reply drafts, staged via Herald, posted only on Blaze approval |
| **0xRay Voice** | Voice / visuals | R | I | I | Voice review of drafts and sanitized proof visuals |
| **Herald** | Comms staging | C | I | I | Stages outbound copy for Blaze approval; never posts unapproved |
| **Rivet** | Security auditor (internal) | I | R | C | Read-only audits on live internal repos (Phase 2) |
| **Nibbler** | OG seat (flagship) | I | I | I | Included in the flagship seat set |
| **Dynamo** | Product eng (internal) | I | I | I | Stays internal |

## Non-Negotiables

1. **Low compute:** no new routines without approval.
2. **No untested seats in public:** zero public release of seats that have not passed their fire-test gate.
3. **Board-first tracking:** all execution is tracked on the Bifrost board and in PRs, not in chat chatter.
4. **Owner gate:** Blaze gives GO on every publish, tag/release, listing, and spend.
5. **Separation of powers:** the builder never grades its own diff and the reviewer never merges; Forge merges only after green CI and Critic Strict PASS at the exact head.
