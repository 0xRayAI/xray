# Cadence

The working rhythm under [OP-PROC.md](OP-PROC.md). House rows in this folder override the pack rules when they conflict.

Pack process: the kit [CADENCE](https://github.com/0xRayAI/xray/blob/main/grok-bot/CADENCE.md) and [OP-PROC](https://github.com/0xRayAI/xray/blob/main/grok-bot/OP-PROC.md).

## RACI (who does what)

R = does it, A = answers for it, C = consulted before, I = told after. Every card carries R and A. The coordinator refuses a card missing either.

Card default: R is the implementer, A is the reviewer, C is the tester, I is the other implementer. Rename the roles to your seats.

| Step | owner | coordinator | implementer | reviewer | tester |
| --- | --- | --- | --- | --- | --- |
| Ranking and next phase | C | A/R | C | C | I |
| Packet and acceptance tests before code | I | C | R (own cards) | A | C |
| Build the fix | I | I | R (own cards) | A | C |
| Review verdict | I | I | C | A/R | C |
| Merge to the integration branch after PASS, head-pinned | I | I | R (own cards) | A | C |
| Integration deploy and sha in the room | I | I | R | A | I |
| Retest walk | I | I | I | A | R |
| main, production, publish, spend, credentials | A | C | R (only on the owner's direct ask) | C | I |
| Beat line in the room | I | R | R | R | R |
| Board row change and drift check | I | A/R | C | C | C |
| OP-PROC text | C | A | R | R | R |
| Daily digest | I | A/R | R | R | R |
