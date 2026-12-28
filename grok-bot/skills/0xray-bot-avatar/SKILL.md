---
name: "0xray-bot-avatar"
description: "Use this when creating or updating a 0xRay Grok Bot sidebar or public template avatar icon — enforces pure-vector 1024×1024 SVG-to-PNG marks on pure #000000 black, emblem-grade storytelling over stock UI icons, 32px circular-crop optical QA, non-colliding fleet colors, and headless Chrome rendering before UpdateAvatar."
---
# 0xRay Bot Avatar (Pure-Vector Sidebar & Template Icon)

Create or update a 0xRay Grok Bot sidebar/template profile avatar as a crisp 1024×1024 pure-vector SVG rendered to PNG on pure `#000000` black.

> Distinct from `0xray-suited-bot` (3/4 armored hero bust for X social cards and spotlights). Use this skill strictly for bot profile pictures (`UpdateAvatar`) and public Grok Bot template icons.

> **Paths:** `<avatars-dir>` is the local working folder for avatar SVG sources and rendered PNGs (box convention: `/workspace/template-avatars`). The committed copies live in this repo under `docs-site/static/img/template-avatars/`.

## 1. Visual & Geometry Spec
- **Canvas:** `viewBox="0 0 1024 1024"`, `width="1024" height="1024"`, with `<rect width="1024" height="1024" fill="#000000"/>` as the first element (pure `#000000`, never off-black `#0a0c14`, never JPEG).
- **Safe area:** Keep all icon geometry inside `x, y ∈ [136, 888]` (~13–16% margin on every side) so circular and squircle avatar crops never clip the mark.
- **Color rule:** One vivid flat foreground hex (`#RRGGBB`) per bot, plus `#000000` negative-space cutouts. Use a `#FFFFFF` secondary accent slash/beam only when it is load-bearing to the bot's identity (for example, Chaos's diagonal bolt). Use white sparingly across the fleet.
- **Forbidden:** No gradients, drop shadows, glow/blur filters, outer rings/frames/badges, or text/letters.
- **Small-size readability:** Keep negative-space gaps at least `22px` wide (`>= 48px` when splitting major silhouette pieces) so the mark reads clearly at `24–32px` in the sidebar.
- **File-size sanity check:** Pure-vector 1024×1024 PNGs typically land at `10–60 KB` (and always well under `UpdateAvatar`'s 5 MB limit). Anything above ~150 KB signals unintended raster noise or gradients.

## 2. Emblem Craft & Optical QA
Clean and legible is the floor, not the bar. Every bot mark must read as a custom faction emblem, not a stock UI icon:
- **Put a story or twist inside the silhouette:** Match the personality of `arch1` (hand-cut keystone blocks), `chaos` (bug split by a white diagonal bolt), and `critic` (`✓` and `✗` verdict marks carved inside the lens).
- **No generic stock nouns:** Avoid plain padlock-in-shield, standard bar charts, settings-menu sliders, plain satellite dishes, or cute round binoculars on new or redrawn icons.
- **Bold custom silhouette over small primitives:** Prefer one sculpted, angular, or tilted silhouette with a sharp internal cut over scattered thin shapes.
- **32px sidebar-scale QA (mandatory):** Before showing a candidate to the owner, render a contact sheet comparing it side-by-side against `arch1`, `chaos`, and `critic` at 200px, 64px, and 32px inside a circular crop on `#111114` dark sidebar chrome. If it looks stock or loses its story at 32px, redraw it.
- **Versioned drafts:** Save proposed redraws in a versioned folder (e.g. `<avatars-dir>/v3/` and `<avatars-dir>/v3/svg/`) until the owner approves; never overwrite live `<avatars-dir>/<slug>.png` files before approval.

## 3. Fleet Color & Motif Allocation (No Collisions)
Pick an unused hue and unmistakable single-object silhouette when adding a new bot:

| Slug | Hex | Color | Motif |
|---|---|---|---|
| `agent-fleet` | `#FFC400` | Gold | Twin fleet chevrons split by central lightning bolt |
| `arch1` | `#00E5FF` | Bright Cyan | Geometric keystone arch |
| `chaos` | `#FF0099` (+ `#FFFFFF`) | Vivid Magenta | Tilted bug sliced by white diagonal bolt |
| `critic` | `#F59E0B` | Amber | Magnifying glass with `✓`/`✗` PASS/FAIL cutout |
| `rivet` | `#00D98B` | Emerald | Tactical shield + padlock cutout |
| `forge` | `#FF3D12` | Molten Red-Orange | Blacksmith anvil + flame cutout |
| `herald` | `#00A6FF` | Sky Blue | Parabolic broadcast dish + feed horn + 2 signal arcs |
| `nibbler` | `#FF7A00` | Warm Orange | Segmented worm + eye cutout + top antenna |
| `sound` | `#A855F7` | Electric Violet | 3-channel mixer faders + staggered caps |
| `lookout` | `#2DD4BF` | Bright Teal | Twin tactical telephoto binoculars |
| `voice` | `#FF2E54` | Crimson-Coral | Studio broadcast mic with 3-slit grille + U-cradle |
| `dynamo` | `#6366F1` | Electric Indigo | 8-ray radiant sun + 3-blade swirling vortex core |
| `x-growth` | `#A3E635` | Electric Lime | Stepping growth bars + rising breakout arrow |

## 4. Workflow
1. **Write the source SVG** to `<avatars-dir>/svg/<slug>.svg` (or `<avatars-dir>/v<N>/svg/<slug>.svg` for a redraw draft) following Sections 1–2.
2. **Render to 1024×1024 PNG** using headless Chrome/Chromium:
   ```bash
   CHROME=$(command -v google-chrome || command -v chromium || command -v chromium-browser || find "$HOME/.cache/ms-playwright" -name chrome -type f 2>/dev/null | head -n 1)
   "$CHROME" --headless=new --no-sandbox --disable-gpu --window-size=1024,1024 \
     --screenshot="<avatars-dir>/<slug>.png" \
     "file://<avatars-dir>/svg/<slug>.svg"
   ```
3. **Run 32px optical QA:** Build a contact sheet alongside `arch1`, `chaos`, and `critic` (200px, 64px, and 32px circular-cropped on `#111114`) and inspect it with `Read`. Verify `1024×1024` dimensions, pure `#000000` background, clean cutouts, and `10–60 KB` file size.
4. **Get owner approval before applying or publishing:** Show the before/after or rendered PNG to the owner first. Once approved, promote any versioned draft into `<avatars-dir>/<slug>.png` (and `svg/`), update the live motif row in Section 3, and apply on that bot with `UpdateAvatar` (`action: "set"`, `path: "<avatars-dir>/<slug>.png"`).
5. **Repo sync (when publishing templates):** Commit approved PNGs + SVGs to `0xRayAI/xray` under `docs-site/static/img/template-avatars/` via a PR once the owner approves.
