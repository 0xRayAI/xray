# Teleport onboarding index

Standard fleet onboarding packets a Teleport child seat may need. Packets that already live in this repo are **referenced by repo path, not copied**. Only the seat getting-started skills that existed solely on the box are checked in here, under `onboarding/<slug>/`.

## Packets

| Packet | Where | Source |
|---|---|---|
| stand-up-fleet | `grok-bot/skills/stand-up-fleet/SKILL.md` | repo (reference only) |
| GitHub App setup | `grok-bot/skills/stand-up-fleet/github-app-setup.md` | repo (reference only) |
| Fleet setup seat map | `house/live/docs/fleet-setup.md` | repo (reference only) |
| Forge getting started | `teleport/onboarding/forge-getting-started/SKILL.md` | checked in from the box skill library |
| Critic getting started | `teleport/onboarding/critic-getting-started/SKILL.md` | checked in from the box skill library |
| Herald getting started | `teleport/onboarding/herald-getting-started/SKILL.md` | checked in from the box skill library |
| Fleet setup getting started | `teleport/onboarding/fleet-setup-getting-started/SKILL.md` | checked in from the box skill library |
| Feed scout getting started | `teleport/onboarding/feed-scout-getting-started/SKILL.md` | checked in from the box skill library |
| House-starter CoS getting started | `teleport/onboarding/getting-started/SKILL.md` | checked in from the box skill library |
| Teleport child getting-started template | `teleport/getting-started/SKILL.template.md` | this kit |

## When a Teleport child seat uses which packet

| Situation | Use |
|---|---|
| **Fresh fleet** (no house, no board routes, no suits yet) | `grok-bot/skills/stand-up-fleet/SKILL.md`, with `grok-bot/skills/stand-up-fleet/github-app-setup.md` for seat GitHub Apps and `house/live/docs/fleet-setup.md` for the seat map. `teleport/onboarding/fleet-setup-getting-started/SKILL.md` is the first conversation for that setup. |
| **New seat by role** (a new bot that takes a standard role) | The matching role skill: `teleport/onboarding/forge-getting-started/SKILL.md`, `teleport/onboarding/critic-getting-started/SKILL.md`, `teleport/onboarding/herald-getting-started/SKILL.md`, `teleport/onboarding/feed-scout-getting-started/SKILL.md`, or `teleport/onboarding/getting-started/SKILL.md` (house-starter CoS). |
| **Partial self-port** (a child takes a slice of its parent) | `teleport/getting-started/SKILL.template.md` filled for the child, **plus** the parent's role skill from the table above (for example `teleport/onboarding/forge-getting-started/SKILL.md` when the parent is a Forge seat), scoped by the scope manifest MOVE list. |

## Host skill mirrors

The six `teleport/onboarding/<slug>/SKILL.md` files are the canonical Suit v5 onboarding skills. `0xray upskill` installs pinned copies into `.agents/skills/`, `.opencode/skills/`, `.grok/plugins/0xray/skills/`, `.hermes/plugins/xray-hermes/skills/`, `.openclaw/skills/` and `.claude/skills/`, and upgrades existing legacy `teleport/onboarding/` copies in the target project. Edit the canonical files, then run `node scripts/node/upskill.cjs --write-pins`.

## Rules
- Do not copy repo packets into `teleport/`; link the repo path.
- Onboarding packets carry no secrets. Secrets move only through the vault env_secret form.
- `teleport/scripts/teleport-selftest.sh` checks that every repo path named in this file exists.
