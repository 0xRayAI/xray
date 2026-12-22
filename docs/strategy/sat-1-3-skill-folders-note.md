# Proposal: Grok Bot 1.13.1 skill files for static fleet reference docs

Source: Saturday Dec 19, 2026 AI alpha digest, actions 1 and 3. Status: proposal only. Nothing is moved, copied or deleted by this note.
Labels: A = checked in this repo or the cited source, B = owner decision, C = inference, D = unknown.
Corrected before opening: conference answers from Forge and Critic are folded in below (Dec 21, 2026).

## What 1.13.1 added (A, Grok Bot changelog as mirrored at patchbot.io, Dec 18, 2026)
- "A skill can keep files saved with it, which you can open, edit, and Roll back, and your Bot can read one without turning its computer on."
- A saved skill can keep a folder of files from the Bot's computer.

## Why it matters for the fleet (C)
Static reference text that a seat re-reads on every wake would cost a computer wake and context. If that text lives as files saved with a skill, the seat can read it without starting its computer. Rollback may give a way back when a skill edit goes wrong (see question 3).

## Candidate static reference docs (A, paths on 0xRayAI/xray main at 4d0aeba)
Sizes are from `git ls-tree -l`. Commit counts are over the 30 days to Dec 21, 2026.

| Path | Bytes | Commits (30 days) | Assessment |
| --- | --- | --- | --- |
| grok-bot/ops/LEAN-COMPUTE.md | 2,929 | 1 | Candidate (C): short, stable review-level rules |
| grok-bot/ops/SEATS.md | 5,973 | 1 | Candidate (C): role reference |
| grok-bot/CADENCE.md | 10,630 | 3 | Not static (A): changed 3 times in 30 days |
| grok-bot/templates/house/fleet/WAKE-ROUTINE.md | 18,168 | 9 | Not static (A): changed 9 times in 30 days |

Not candidates (C): grok-bot/OP-PROC.md (61,611 bytes, changes often, is the SSOT and should stay one copy), generated packets, anything with secrets or seat keys.

## Conference answers (Forge and Critic, Dec 21, 2026)
1. **Drift.** A file saved with a skill becomes a second copy of the repo file, and it can drift (A). Drift already exists between installed kit copies and main: the installed `@0xray/grok-bot@0.1.36` in the Critic and Herald suits differs from main on `CADENCE.md` and `templates/house/fleet/WAKE-ROUTINE.md`, and ships no `ops/` folder, so `ops/LEAN-COMPUTE.md` and `ops/SEATS.md` are not in it. The repo copy stays the SSOT, and any skill copy must name the source commit it came from.
2. **Seats re-reading on every wake.** No seat re-reads these four candidates on every wake (A, `grok-bot/ops/packets/PACKET-STATION-BOOT.md:26,76`). Station boot reads HOUSE.md, the OP-PROC file named on its `OP-PROC:` line, the newest two NOTES entries, TRACKS, open board cards, and the station skill. That lowers the saving this proposal expected (C).
3. **Rollback.** Whether rollback covers the saved files or only the skill text is unverified (D). The changelog wording suggests saved files can be rolled back, but this was not tested.

## Open questions
- B: whether the saving from LEAN-COMPUTE.md and SEATS.md as skill files is worth a second copy at all, given that station boot does not read them on every wake.

## Not in scope
No kit change to @0xray/grok-bot is proposed here. A kit change (Saturday action 3) waits on the answers above.
