---
name: 0xray-chat-card
description: >-
  Use this when rendering a real agent message, boot checklist, or live proof as
  a clean dark chat-window card for X posts and replies — enforces zero outer
  header/footer ceremony, circular suited-bot avatar, inline monospace proof
  pills, and public hygiene.
---
# 0xRay Chat Card (Clean Agent Receipt Visual Skill)

Use this skill whenever turning a real agent status report, boot checklist, PR check, or live proof into an authentic, clean dark chat-window card for X posts and replies.

## 1. Core Aesthetic: Zero Outer Ceremony (Hard Rule)
- **No outer top header bar** (never put `0xRay AI @0xRayAI`, lightning logos, or status pills above the chat window).
- **No outer bottom footer bar** (never put `github.com/...` links or taglines below the chat window — the X post text already carries the handle and URL).
- **No meta filler badges** inside the card (never add `"Sanitized Public Receipt"`, `"Live Agent Receipt"`, or repeat the message's checks as extra chips underneath the bubble).
- **Canvas & framing:** `1600×840` landscape PNG on a deep dark charcoal/navy backdrop (`#080c12` with very soft radial glow behind the window). The chat window itself fills ~86–90% of the canvas width so the message reads cleanly even in a mobile X feed.

## 2. Chat Window Anatomy
1. **Minimal window chrome bar:**
   - Subtle top bar with three macOS traffic-light dots on the left (`#ff5f56`, `#ffbd2e`, `#27c93f`) and a centered monospace title: `<Agent Name> · <Plain Role> · <Repo/PR ref>` (e.g., `Rivet · Security Auditor · 0xRayAI/xray#1394`).
2. **Sender row (left-aligned inside the window):**
   - **Circular suited-bot avatar (56–64px)** with a subtle 2px role-colored glow ring (generate or reuse the agent's canonical chest-up suited portrait via the `0xray-suited-bot` skill — no raised hands, role-colored glowing HUD goggles, e.g., warm amber/orange for Rivet, cyan for Lookout/Nibbler, emerald for Critic).
   - **Bold sender name** (`Rivet`) on line 1; **plain role subtitle** (`Security Auditor · Read-only takeover`) in muted gray on line 2.
3. **Message bubble:**
   - Deep slate rounded rectangle (`#121a26` fill, subtle border, 3px vertical accent stripe on the left edge in emerald `#34d399` or the agent's accent color).
   - Generous padding (`28–32px`), high-contrast off-white sans-serif body (`24–26px`, `1.55` line height) so every word is effortlessly readable on phones.
   - **Inline color-coded monospace pills** for the concrete technical proof:
     - **Cool cyan/blue pills** for repo/PR refs and commands (`0xRayAI/xray#1394`, `chmod 600`, `foundry inspect --skip-live`).
     - **Emerald pills** for pass states (`TELEPORT VERIFY: PASS`, `ok: true`).
     - **Amber/gold pills** for zero-miss / key milestone proof (`0 transport misses`).

## 3. Mandatory Public Hygiene Before Rendering
- Keep the authentic agent voice and real verified facts from the original message.
- **Strip all private/internal details before rendering:**
  - Remove internal filesystem paths (absolute paths on the machine or a user home directory).
  - Remove raw key filenames and sha256 hashes.
  - Remove internal-only seat coordination names when outsiders don't need them (keep the named public agent like `Rivet`).
- Always spell `0xRay` with digit zero (never `OxRay`, `XRay AI`, or `xRayAI`).

## 4. Reference Assets & Verification
- Reference v3 card: the approved clean dark chat-window receipt card (`1600×840`)
- Reference Rivet suited avatar: `docs-site/static/img/fleet-suits-v6/avatars/rivet-avatar.png` (`1024×1024`, built with `0xray-suited-bot`)
- **Final visual gate:** Always inspect the rendered PNG before sharing. Verify: zero outer header/footer ceremony, crisp avatar crop with no hand artifacts, zero text clipping or overlap, legible pills at mobile scale, and zero leaked paths/hashes.
