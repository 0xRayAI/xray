---
name: 0xray-suited-bot
description: >-
  Use this when generating a suited 0xRay bot illustration or compositing one
  onto a 16:9 social card, spotlight, or roster plate — enforces the locked v6
  heroic 3/4 bust framing, wide compact high-set tactical cuirass, ~45%
  rain-slicked dark obsidian faceted armor, unique per-bot visor hardware
  (Lookout protruding telephoto goggles + 3-piece spyglass, Dynamo violet visor
  with centered sun + vortex tornado emblem), icon-only role emblems (zero armor
  text), no raised hands, and zero outer card ceremony.
---
# 0xRay Suited Bot Visual Skill (v6 Canonical Standard)

Use this recipe whenever generating a suited 0xRay bot illustration or compositing one onto a 16:9 social card, spotlight, or roster plate.

## 1. Framing, Angle & Chest Proportions (Hard Rules)
- Frame as a **tight heroic 3/4 bust portrait** (helmet, broad armored shoulders, and compact upper chest only), angled ~3/4 toward the camera.
- **Wide, compact, high-set tactical cuirass:** Upper pectoral armor plates must be **wider than they are tall**, flat-planed and sharply angular, sitting **high right below the collarbone/traps** around a compact sternum plate (think Halo / MK85 tactical upper chest armor). Never generate elongated vertical chest slabs, drooping/rounded lower-chest curves, or a visible lower ribcage/stomach.
- **Tight upper-chest bust crop:** Crop cleanly just below the compact upper pectoral armor.
- **Never include a raised hand or open fingers in frame.** Keep arms down and out of frame to avoid finger artifacts and keep focus on the helmet, visor, and armor.

## 2. Canonical Armor & Material Language (~45% Rain-Slicked Wet-Obsidian)
- Use the canonical suit reference (the owner-approved canonical suit image chosen by Blaze) and locked `X Growth` v6 proof (`docs-site/static/img/fleet-suits-v6/avatars/x-growth-avatar.png`) for material and lighting continuity. Always generate fresh art with `GenerateImage` — **never paste a raw reference JPEG directly onto a plate**.
- **Armor finish (~45% wet-obsidian sweet spot):** Semi-gloss, rain-slicked **dark obsidian / machined carbon** with sharply cut, interlocking faceted geometric plates across the chest, collar, shoulders, and helmet; crisp cool specular edge highlights catching rain droplets; subtle recessed accent seams tinted in the bot's signature color. Avoid noisy/over-glossy 80% chrome clutter and avoid smooth generic rounded vests.
- **Helmet branding:** Clean `0xRay` (digit zero, never `OxRay`) stenciled on the forehead — never garbled text.
- **Icon-only role emblems (ZERO text labels):** Put a crisp, glowing, **icon-only** role emblem on the chest or shoulder — **never add text labels** like `X GROWTH`, `LOOKOUT`, or `FORGE` on the armor itself.

## 3. Per-Bot Uniqueness (9 Active Fleet Bots — Never Just Recolor One Helmet)
Every fleet bot must be unmistakable at a glance without reading card text. Never reuse the exact same visor/helmet silhouette with only a color swap:
1. **Lookout** (`lookout`) — asymmetric dark-metal **twin-optic tactical goggles** with a **heavy protruding multi-ring cyan-blue telephoto barrel lens** over one eye and a recessed dark secondary optic over the other + icon-only cyan **nautical spyglass** emblem (strictly 2 barrel tiers + eyepiece as 3rd piece, no tripod)
2. **Forge** (`forge`) — heavy angular molten-amber welding blast-shield visor + vented jaw guard + icon-only flame emblem
3. **Critic** (`critic`) — precision twin-optic emerald crosshair diagnostic scanner goggles + icon-only check-in-crosshair emblem
4. **Rivet** (`rivet`) — riveted blast helmet + warm amber slit visor + icon-only shield-and-padlock emblem
5. **Dynamo** (`dynamo`) — **translucent electric-violet V-shaped glass visor with a centered radiant golden sun suspended inside (subtle 3D luminous depth behind the glass)** + electric-violet temple coil vents + icon-only violet **vortex tornado** emblem
6. **Herald** (`herald`) — helmet-mounted comms antenna + cyan-gold radio-wave signal visor + icon-only broadcast dish emblem
7. **0xRay Voice** (`voice`) — gold wraparound audio-waveform visor + acoustic ear-cups + icon-only waveform emblem
8. **X Growth** (`x-growth`) — twin side telemetry fins + panoramic cyan-mint visor displaying **only** the crisp double-struck mathematical `𝕏` and rising growth curve arrow (no heart icon) + icon-only rising bar-and-arrow chart emblem
9. **Nibbler** (`nibbler`) — twin-optic teal scout goggles with glowing rings + icon-only segmented worm emblem

## 4. Generation & Quality Gate
- Prompt explicitly for: tight heroic 3/4 bust portrait, **no hands or fingers visible**, wide compact high-set angular tactical cuirass (wider than tall, zero elongated torso or drooping plates), ~45% rain-slicked dark obsidian interlocking faceted armor with subtle role-tinted recessed seams, unique role-specific visor/helmet hardware, **icon-only role emblem (zero armor text)**, crisp digit-zero `0xRay` forehead stencil, dark rain/bokeh rim lighting.
- **Visually inspect every generated image before compositing.** Reject and regenerate if any hand/finger appears, if chest plates look elongated or drooping, if text appears on the shoulder/chest, if two bots look like recolors of the same helmet, or if `0xRay` is misspelled with the letter `O`.

## 5. Compositing onto 16:9 Social Cards (Zero Outer Ceremony)
- **Zero outer header/footer ceremony** (no `0xRay AI @0xRayAI` top bar, no `github.com/...` footer chrome).
- **Hero Spotlight (`1600×900` PNG):** Blend the `1024×1024` suited portrait seamlessly into the right side of a 16:9 dark-grid editorial canvas using a soft atmospheric gradient fade (never trap the suit inside a hard rectangular box). Put the bot's role kicker, bold name, 1-line description, and 3 crisp capability rows on the left.
- **Roster / Multi-Bot Card (2–4 bots):** Frame each bust portrait inside a crisp circular ring in that bot's accent color on a dark-grid panel, with bold monospace bot name and a 2–4 word plain-English role label underneath.

## 6. Outsider Clarity Check
- Apply the 3-second outsider test before shipping: zero internal jargon, zero overlap or clipping, and unmistakable per-bot identity at a glance.
