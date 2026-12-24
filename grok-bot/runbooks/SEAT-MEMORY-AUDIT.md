# Seat memory audit runbook

Cross-fleet prompt that audits a seat's standing behavior rules in durable memory, so the seat's suit, board logging, and operating discipline survive compactions and chat clears. It covers durable behavior memory, which [survive-compact](../skills/survive-compact/SKILL.md) does not: that skill covers disk recovery only.

Credit: Rivet wrote the original 3-pillar prompt. It is extended here with Bifrost board activity logging. Blaze approved adding it to the pack.

Paste this prompt to a seat as written:

```text
Audit your standing behavior rules in durable memory so your suit, board logging, and operating discipline survive compactions and chat clears.

1. List every standing behavior rule you currently have saved.
2. Check what is missing for your seat and lane, specifically:
   - Live suit loop: on every substantive work turn or peer ping (not just scheduled wakes), read your suit's `.xray/state/STATION.md` and scope manifest first, update `STATION.md`, prepend the turn outcome to `.xray/state/NOTES.md`, and save deliverables/reports in your own suit folder.
   - Bifrost board activity logging: on every substantive chat turn, peer ping, or wake, source your seat's `/home/box/seat-config/<seat>/env.sh` and log your activity to the Bifrost board via `$LIVE_INBOX <seat>` (`--turn start` at start, `--prompt` for owner/peer/routine turns, `--subagent start|end` when dispatching helpers, `--handoff` for PR handoffs, and `--turn end` on finish).
   - Verify from source: always inspect the live diff, files, or tool output yourself before giving a PASS, FAIL, approval, or factual claim—never rubber-stamp a peer summary.
   - Fleet handoffs & boundaries: use the <=10-line handoff header (`Scope`, `Ref`, `Cause`, `Gates`, `Rerun`, `Next owner`), respect single-writer files (read `TRACKS.md` read-only unless you own it), use only your own seat key, and enforce your lane's hard boundaries (read-only vs write, approval gates, no secret printing).
3. Save the missing rules to your durable behavior memory right now (without duplicating rules you already have), backfill today's work into your suit's `STATION.md`, `NOTES.md`, and the live Bifrost board if missing, and reply with the exact rules you saved plus confirmation of your suit and board updates.
```

See also: [fasten-suit-per-agent](../skills/fasten-suit-per-agent/SKILL.md), [survive-compact](../skills/survive-compact/SKILL.md).
