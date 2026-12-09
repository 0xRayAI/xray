# SSOT Controller Enforcement — grok-bot Station Surface

Companion to the core PreToolUse PR. Grok Bot has only a webhook + station skill (no PreToolUse/PostToolUse). This surface must still enforce the same controller-model resolve and residual-fork check.

## Changes (Phase 2)
- Extend `grok-bot/skills/station/SKILL.md` Light path with a mandatory SSOT/controller resolve step before any write or spawn.
- Add residual-fork checklist on the way-out section.
- Update the station-boot stanza in `grok-bot/OP-PROC.md` to name the controller resolve.
- House doctor warning when the resolve stamp is missing from STATION.md.

## Lean prompt fragment (for the station skill)
```
Before any write or spawn: resolve the controller model (one SSOT). 
If content would introduce a duplicity pattern (duplicate controller, colliding tree, residual fork), deny and card it.
Stamp the resolve on STATION. No card = incomplete turn.
```

See the core packet for the full 10 principles and remaining phases.
