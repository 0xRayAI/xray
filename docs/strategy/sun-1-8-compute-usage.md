# Compute note: usage-limit principle, routine drains, adopt-or-link candidates

Sources: Sunday Dec 20, 2026 digest actions 1 and 8; Saturday Dec 19 digest action 2. Status: note for review. No routine is changed.
Labels: A = from the cited source, C = inference, D = unknown.
Corrected before opening: Critic's usage readout is folded in below (Dec 21, 2026).

## The stated principle (A)
Elon, Dec 19, 5:28 PM CT: Grok Bot usage limits follow the principle that revenue must be at least break-even, or the user must allow Grok to train on the data. https://x.com/elonmusk/status/2134430783687499789

## Existing fleet rules (A, main at 4d0aeba)
- grok-bot/runbooks/OPERATING-REFERENCE.md#usage-burn (#1353): stop on a repeated error, one retry after back-off for a clear transient, no unasked screenshots.
- grok-bot/ops/LEAN-COMPUTE.md: smallest review that matches risk, stay quiet on repeats.
- docs/strategy/2026-12-governed-harness-plan.md: "Low compute: no new routines without approval."

## Routine drains (A, from Critic's usage readout, Dec 14–21, 2026; not measured by this note)
- Routines were about 16% of usage over Dec 14–21. About 84% of usage did not come from routines.
- Top routine drains:
  - Forge's Bifrost eng inbox wake: 6%
  - Bifrost critic inbox wake: 5%
  - Lookout board inbox wake: 2%
- The daily 8 AM CT alpha digest was under 1%.
- So any look at routine drains should start with the Bifrost inbox wakes, not the digest (C). Any change to a routine needs approval.

## Adopt-or-link candidates (A, /workspace/bot-watch/marketplace.json, Dec 20)
| Name | What it does | Traction |
| --- | --- | --- |
| Usage Watch | Calendar of routines up to usage reset, marks biggest usage drains | #37 trending, 519 adds |
| Script This Routine | Turns mechanical routine checks into scripts, moves polling to event triggers | #38 trending, 387 adds |
| BotImprover | Weekly audit of noisy empty wakes, retry loops, schedule mismatches | #29 trending, 513 adds |

## Owner-only decision (B)
Whether the fleet accepts training on its data or budgets for paid usage (Sunday action 2). This note does not decide it.
