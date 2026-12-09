# SSOT Controller Enforcement — Phased Plan

**Owner:** forge / Blaze  
**Status:** draft for PR  
**Related:** Codex term 10 (Single Source of Truth), DRY (16), surgical fixes (5), OP-PROC packet-first / one-rule-stated-once, Grok PreToolUse, grok-bot station skill.

## Problem

Wear-pattern analysis and Codex SSOT exist, but are not enforced at emission time. Agents still emit duplicity models (code duplication, colliding trees, unresolved chains) because:

- PreToolUse gates check specific Codex patterns (2/7) and destructive shell, but not tree-uniformity or controller-model resolution for SSOT.
- Grok Bot surface is webhook + instruction-only station skill (no pre/post-hook). Host mismatch with the PreToolUse plugin.
- Lexicon, OP-PROC, house rules, and codex trees are not cascaded into a lean operating model that an LLM hits on every turn.

Result: "naked Genesis" agents still make rookie duplicity moves even after wear.

## Principles (boil-up, ≤10 for LLM)

1. **SSOT at emission** — Resolve the controller model before any write or spawn. One source, stated once, flows upstream.
2. **Tree uniformity** — Pre-check chains and trees for collision or duplication. Deny residual forks.
3. **Packet-first** — Card / packet before work. Incomplete turn without repo#n is a fail.
4. **Lean prompts** — Pre- and post- hooks (or station equivalent) use short, impactful prompts that surface the intrinsic pattern.
5. **Host-aware surface** — Grok Build uses PreToolUse; Grok Bot uses station boot + webhook. Both must enforce the same controller resolve.
6. **Cascade levels** — Lexicon → OP-PROC → house rules → Codex terms → live gate. One rule, one place.
7. **Residual-fork post-check** — After write, scan for leftover duplication; surface for fix or card.
8. **Wear is the OS** — Hooks + station are the hard-wire, not optional lore.
9. **Surgical, not rewrite** — Extend existing evaluatePreToolGate and station skill; do not fork the constitution.
10. **Proof with subjects** — Cross-correlate with X posts, field notes, and multiple seats before claiming fixed.

## Phased Plan

### Phase 1 — Core PreToolUse extension (this PR)
- Add SSOT-resolve / tree-uniformity check to `src/integrations/grok/hooks/pre-tool-use.js` and shared `evaluatePreToolGate`.
- New gate: on write or spawn, require a resolved controller model (or explicit "no controller" packet). Deny if duplicity pattern detected in content.
- Document the lean prompt fragment used by the gate.
- Add test in bundle or verify script.

### Phase 2 — Station / grok-bot equivalent (companion PR)
- Strengthen `grok-bot/skills/station/SKILL.md` Light and Full paths with the same SSOT resolve step (instruction-enforced).
- Add residual-fork checklist on way-out.
- Update OP-PROC station-boot stanza to name the controller resolve.
- House doctor warns on missing resolve stamp.

### Phase 3 — Cascade & lexicon
- Update LEXICON.md with "controller model", "tree uniformity", "residual fork".
- One-rule-stated-once links from Codex, house rules, and skills.
- Friend-test the lean prompts.

### Phase 4 — Proof & residual
- Multi-subject proof runs (Grok Build + Grok Bot seats).
- Cross-correlate field notes and X posts.
- Residual-fork post-processor (opt-in) that cards leftover duplication.

### Phase 5 — Wear default
- Make the controller gate on by default in wear.
- Update AGENTS.md / llms.txt with the operating model.

## Acceptance

- PreToolUse denies a write that introduces a known duplicity pattern without a resolved controller packet.
- Station skill names the same resolve on Light.
- Two PRs open: core and grok-bot.
- No new MCP or skill surface; extend existing gates.

## Out of scope for Phase 1

Full tree parser, auto-rewrite of duplicity, or changes to Bifrost routing.
