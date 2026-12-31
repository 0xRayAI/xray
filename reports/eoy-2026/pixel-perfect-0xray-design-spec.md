# 0xRay Visual Overhaul Spec — `pixel-perfect-screenshot` (Blaze🔥 2026 Year in Review)

**Author:** `📡 herald` (Brand Voice & Visual Craft)  
**Target Repo:** `/workspace/pixel-perfect-screenshot` (`htafolla/pixel-perfect-screenshot`)  
**Implementer:** `🔥 forge`  
**Trigger:** Blaze feedback — *"also the design is no good. blaze has no fire emoji next to it it does not look like 0xray."*

---

## Diagnosis (Why the Current Lovable Build Fails the 0xRay Bar)
1. **Missing `Blaze🔥` identity:** `BLAZE` / `Blaze` appears in `<title>`, `og:title`, topbar `.brand`, hero, fleet names, `@Blaze0x1` avatar (`"B"`), and footer with **zero `🔥` emoji**.
2. **Generic dark-navy SaaS palette:** `src/styles.css` uses soft blue-purple navy (`oklch(0.15 0.013 266)`) + generic warm gold (`oklch(0.77 0.165 70)`) + flat 1px translucent cards. That reads as a stock Lovable template, **not** 0xRay.
3. **Missing 0xRay mark & layered metal depth:** The topbar, hero `.system-core`, and footer use Lucide `<Layers3 />` + plain-font `0xRay` text (violating `draw-0xray-logo`), and cards have 1–2 flat layers instead of 0xRay's signature **≥4-depth stamped industrial plates** (void slab → chamfered/beveled frame + rivets → recessed tray → raised plaques → crisp flat-fill type + cyan/orange glow inlays).
4. **Public copy leak (`0xray-brand-voice` §2.4):** `src/routes/index.tsx:887` renders `"Dist & Research"` in the public seat-group filter — public UI must never say `Dist`.

---

## 1. `Blaze🔥` Branding & Copy Audit (Exact File Touchpoints)

| File | Location | Current | Replace With |
|---|---|---|---|
| `src/routes/__root.tsx` | lines 84–90 (`meta`) | `"Blaze — 2026 Year in Review"`, `author: "Blaze"` | `"Blaze🔥 — 2026 Year in Review"`, `og:title: "Blaze🔥 — 2026 Year in Review"`, `description: "Blaze🔥’s 2026 journey from single CLI agents to verified autonomous fleets."`, `author: "Blaze🔥"` |
| `src/routes/index.tsx` | lines 66–72 (`head`) | `"Blaze — 2026 Year in Review & Fleet Amalgamation"` | `"Blaze🔥 — 2026 Year in Review & Fleet Amalgamation"` (and `og:title: "Blaze🔥 — 2026 Year in Review"`) |
| `src/routes/index.tsx` | lines 100–104 (`fleetNames`) | `"blaze-sc": "Blaze SC Fleet"` | `"blaze-sc": "Blaze🔥 SC Fleet"` |
| `src/routes/index.tsx` | lines 207–214 (topbar `.brand`) | `<Layers3 /> BLAZE \| YEAR IN REVIEW` | `<XRayLogo width={96} />` + `.brand-divider` + `<span className="brand-blaze">BLAZE<span className="blaze-fire" aria-hidden="true">🔥</span></span>` + `<span className="brand-sub">2026 YEAR IN REVIEW</span>` |
| `src/routes/index.tsx` | lines 245–250 (`.edition-badge`) | `2026 YEAR IN REVIEW · JAN 1 – DEC 30 · CT` | `BLAZE🔥 · 2026 YEAR IN REVIEW · JAN 1 – DEC 30 · CT` |
| `src/routes/index.tsx` | line 487 (takeaway #4) | `A dedicated 15-seat personal fleet for Blaze.` | `A dedicated 15-seat personal fleet for Blaze🔥.` |
| `src/routes/index.tsx` | line 808 (`.account-avatar`) | `p.account === "@Blaze0x1" ? "B" : "0x"` | `p.account === "@Blaze0x1" ? "🔥" : "0x"` (style `0x` with `#E45809` hazard slash accent) |
| `src/routes/index.tsx` | line 887 (group filter pill) | `{ key: "dist", label: "Dist & Research" }` | `{ key: "dist", label: "Outreach & Research" }` *(keep `key: "dist"` intact)* |
| `src/routes/index.tsx` | lines 993–999 (footer `.brand`) | `<Layers3 /> BLAZE` | `<XRayLogo width={84} />` + `.brand-divider` + `<span className="brand-blaze">BLAZE🔥</span>` |

---

## 2. Authentic 0xRay Design System & CSS Tokens (`src/styles.css` + `src/routes/__root.tsx`)

### 2.1 Typography (`src/routes/__root.tsx` Google Fonts link)
Add **`Black Ops One`** (0xRay cast-iron stencil display) and **`Chakra Petch`** (weights `600;700`, industrial condensed headings) alongside `Inter` and `JetBrains Mono`:
```
https://fonts.googleapis.com/css2?family=Black+Ops+One&family=Chakra+Petch:wght@600;700&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap
```
- **Stencil / Display accents (KPI numerals, year stamp, major marks):** `"Black Ops One", sans-serif` (flat fill, crisp 1px hard shadow `0 1px 0 #000`, never blurred emboss on small text).
- **Section & Card Headings (`h1`, `h2`, `h3`, plaque titles):** `"Chakra Petch", "Inter", sans-serif`, tight tracking (`-0.02em`), uppercase on stamped eyebrows/badges.
- **Telemetry / Ledger / Serials / Hashes:** `"JetBrains Mono", monospace`.
- **Body prose:** `"Inter", sans-serif` (14–15px, high readability `#D6D8DC`).

### 2.2 Canonical 0xRay Color Tokens (`:root` in `src/styles.css`)
Replace the generic blue-navy/gold `:root` variables with measured tokens from `draw-0xray-logo` (`stamp-FINAL`), `0xray-brand-voice` (`BRAND-SPEC`), and `draw-stamped-card` (Bases A/B/C):
```css
:root {
  color-scheme: dark;

  /* Ground & Metal Depth Stack (void -> slab -> recessed tray -> raised plaque) */
  --background: #08090B;            /* 0xRay canonical void */
  --slab: #16171A;                  /* cast-iron / brushed dark-steel slab */
  --tray: #0E1013;                  /* recessed tray floor */
  --card: #1F2125;                  /* raised riveted plaque */
  --card-hi: #292C32;               /* top-left bevel / hover plaque */
  --secondary: #25282E;

  /* Ink */
  --foreground: #EBEBEB;            /* canonical stencil white */
  --body-ink: #D6D8DC;
  --muted-foreground: #8F96A3;
  --subtle: #5C6370;

  /* Canonical 0xRay Accents */
  --primary: #E45809;               /* 0xRay stencil hazard orange (bright) */
  --primary-deep: #DC5812;          /* 0xRay stencil orange mean */
  --cyan: #5AD6DE;                  /* Base B/C cyan-stencil ledger & HUD */
  --cyan-bright: #3DE0E8;           /* BRAND-SPEC power-up cyan */
  --cyan-glow: rgba(61, 224, 232, 0.22);
  --brass: #F5C518;                 /* BRAND-SPEC power-up yellow / brass */
  --success: #22C55E;
  --destructive: #E05252;

  /* Metal Borders & Bevels */
  --border: rgba(255, 255, 255, 0.09);
  --bevel-hi: rgba(255, 255, 255, 0.12);
  --bevel-lo: rgba(0, 0, 0, 0.78);

  /* Mandatory 6-color Bifrost Rainbow Rail */
  --bifrost-rail: linear-gradient(
    90deg,
    #EF4444 0%,
    #F97316 20%,
    #F5C518 40%,
    #22C55E 60%,
    #3DE0E8 80%,
    #8B5CF6 100%
  );
}
```

### 2.3 Signature Layered Plate Primitives (`>=4` Depth Levels)
Add reusable industrial primitives in `src/styles.css` so every major surface reads as **plates stacked on plates** (top-left lighting, never flat stickers):
- **Page Ground (`body`):** `#08090B` void with a subtle 36px technical telemetry grid (`rgba(90, 214, 222, 0.035)`) and radial top-left gunmetal vignette (`radial-gradient(circle at 15% 0%, rgba(228, 88, 9, 0.07), transparent 45%)`).
- **`.xray-plate` (Raised Riveted Plaque — Base B/C):**
  - `background: linear-gradient(155deg, var(--card-hi) 0%, var(--card) 48%, #181A1E 100%);`
  - `border: 1px solid rgba(255, 255, 255, 0.10);`
  - `box-shadow: inset 0 1px 0 var(--bevel-hi), inset 0 -1px 0 rgba(0,0,0,0.6), 0 10px 26px rgba(0, 0, 0, 0.65);`
  - Optional 4 corner bolts via subtle radial-gradient corner rivets (6px metallic dots with 1px dark AO ring, kept ≥16px clear of text — never put text over rivets).
- **`.xray-tray` (Recessed Well):**
  - `background: var(--tray);`
  - `border: 1px solid rgba(255, 255, 255, 0.06);`
  - `box-shadow: inset 0 3px 12px rgba(0, 0, 0, 0.8), inset 0 0 0 1px rgba(0, 0, 0, 0.45);`
- **`.xray-console-bezel` (Base C Heavy Chamfered Frame for Hero System & Collage):**
  - Thick dark-steel outer bezel (`padding: 14px; background: linear-gradient(145deg, #2C2F35, #181A1F); border: 1px solid rgba(255,255,255,0.12); box-shadow: inset 0 1px 0 rgba(255,255,255,0.14), 0 18px 42px rgba(0,0,0,0.75);`) with a 2px cyan inner edge accent (`box-shadow: 0 0 0 1px rgba(90, 214, 222, 0.25)` on the nested recessed tray).
- **`.bifrost-underline`:** `height: 3px; background: var(--bifrost-rail); box-shadow: 0 0 12px rgba(61, 224, 232, 0.28); border-radius: 2px;`

### 2.4 Inline `0xRay` Stencil SVG Mark (`src/components/XRayLogo.tsx` + `public/favicon.svg`)
Create a clean, reusable `<XRayLogo variant="wordmark" | "mark" width={...} />` SVG component following `draw-0xray-logo`:
- **Spelling HARD:** digit **`0`** + `xRay` (never `OxRay`, never plain-font `Inter` text, never `<Layers3 />`).
- **Visual recipe:** `#EBEBEB` stencil letterforms with crisp stencil bridge cuts on `0`, `R`, `a`, `y`; bold diagonal `#E45809` / `#DC5812` hazard-orange slash bands cutting through the `x` + subtle orange accent spatters on `0` and `y`; `viewBox="0 0 254 100"` (~2.54:1 aspect ratio).
- **Mark variant** (for `public/favicon.svg` and hero core badge): tight `0x` / hazard-slashed `x` emblem on `#08090B` void with 1px beveled steel frame.
- Maintain ≥16px clear space around the logo.

---

## 3. Section-by-Section Layout Overhaul

### 3.1 Topbar (`.topbar`)
- Brushed dark console bar (`background: rgba(14, 16, 19, 0.92); border-bottom: 1px solid rgba(90, 214, 222, 0.18);`).
- Left: `<XRayLogo width={96} />` · vertical steel rule · **`BLAZE🔥`** (bold `Chakra Petch`, `#EBEBEB`) · mono sublabel `2026 YEAR IN REVIEW` (`#5AD6DE`).
- Nav links: crisp uppercase/tracked `Chakra Petch` or `Inter`; active link gets `#EBEBEB` text + 2px `#E45809` bottom indicator bar.
- Right `.year-tag`: stamped brass/dark-steel badge (`border: 1px solid rgba(245, 197, 24, 0.35); color: #F5C518;`) reading `⚡ 2026`.

### 3.2 Hero (`#overview` — `.hero-grid` & `.kpi-grid`)
- **Left (`.hero-copy`):**
  - `.edition-badge`: recessed mono nameplate with pulsing `#3DE0E8` cyan telemetry dot — `BLAZE🔥 · 2026 YEAR IN REVIEW · JAN 1 – DEC 30 · CT`.
  - `<h1>`: `Chakra Petch` 700, crisp white `#EBEBEB` with `"verified autonomous fleets."` highlighted in `#E45809` (with subtle `#F5C518` → `#E45809` metallic gradient or solid `#E45809` for razor-sharp legibility).
  - Primary button (`.primary-button`): `#E45809` hazard orange fill, `#08090B` bold text, top-left bevel highlight, hover `#F26518` + subtle orange glow.
  - Secondary button (`.text-button`): recessed dark-steel pill with `1px solid rgba(90, 214, 222, 0.35)` and `#5AD6DE` text.
- **Right (`.hero-system` — Base C Tech-Console HUD):**
  - Upgrade into `.xray-console-bezel` (outer steel frame + 4 corner hex bolts + recessed `#0E1013` radar tray).
  - Watermark `.year-outline`: `"2026"` in `Black Ops One`, subtle stroked steel outline (`rgba(255,255,255,0.06)`).
  - Orbital rings & crosshairs: `#5AD6DE` cyan dashed/solid HUD rings at `0.18–0.32` opacity.
  - `.system-core`: circular dark-steel medallion with cyan rim glow containing `<XRayLogo variant="mark" width={42} />` + `0xRay` stencil sub-tag (replaces `<Layers3 />`).
  - 4 node plaques (`HARNESS`, `FLEETS`, `eXo GATES`, `BIFROST`): styled as raised riveted micro-plaques (`.xray-plate`). Put a crisp **2px `--bifrost-rail` rainbow underline** directly under the `BIFROST` node!
  - `.system-bottom`: recessed mono bar with `#3DE0E8` `SINGLE AGENT → VERIFIED FLEET` and `#22C55E` `✓ EVOLUTION COMPLETE`.
- **KPI Strip (`.kpi-grid`):**
  - Each `.kpi-card` becomes a raised `.xray-plate` with a 3px top or left `#E45809` accent strip, `#5AD6DE` mono `.kpi-label` + icon, large `Black Ops One` / `Chakra Petch` `.kpi-number` (`#EBEBEB`), and recessed mono `.kpi-note` chip.

### 3.3 Fleet Amalgamation Collage Frame (`.collage-panel`)
- Wrap the collage in `.xray-console-bezel` (heavy dark-steel outer frame + 4 corner rivets + deep recessed `#08090B` well holding the uncropped collage image at natural aspect ratio).
- Add a **3px `--bifrost-rail` rainbow divider** right between the recessed collage frame and `.collage-caption`.
- Style `.collage-caption` as an engraved dark-steel telemetry strip: left side shows fleet names + natural dimensions in `#D6D8DC`, right side shows `#3DE0E8` live status dot + mono fleet count, and the hover `Expand collage` pill uses `#08090B` + `#5AD6DE` cyan border.

### 3.4 Shipping Velocity Graph (`#velocity`)
- Outer `.chart-card`: `.xray-plate` bezel with a recessed `.xray-tray` screen around `<ResponsiveContainer>`.
- Metric switcher pills (`.pills`): recessed steel channel; active pill uses `#E45809` fill + `#08090B` bold text (not muted gold).
- Recharts `<AreaChart>`:
  - Stroke: `#3DE0E8` (`strokeWidth={2.5}`), vertical area gradient from `rgba(61, 224, 232, 0.30)` to `rgba(61, 224, 232, 0.0)`.
  - `<CartesianGrid>`: `stroke="rgba(90, 214, 222, 0.12)"` dashed `3 5`.
  - October breakout `<ReferenceDot>`: `#E45809` hazard-orange core with `#F5C518` outer ring so the October peak pops immediately.
  - Tooltip: `#16171A` cast-iron box, `1px solid rgba(90, 214, 222, 0.35)`, `JetBrains Mono` readout.

### 3.5 Failures → Pinnacles Arc (`#arc` & `#pinnacles`)
- Keep the interactive filter pills (`All`, `Failures`, `Pinnacles`) and search box inside a recessed steel control bar.
- Give the arc an unmistakable **industrial signal hierarchy**:
  - **Failure / Hard Lesson cards:** `.xray-plate` with `3px solid #E05252` (or `#E45809`) left hazard rail, stamped `LESSON / FAILURE` mono badge in `#E05252`, dark recessed `"What changed"` callout well.
  - **Pinnacle cards (`#pinnacles` & pinnacle arc nodes):** `.xray-plate` with `3px solid #F5C518` brass-amber rail, stamped `P1..Pn` serial badge in `Black Ops One` (`#F5C518`), `#5AD6DE` cyan date stamp, and beveled `.receipt` link (`border: 1px solid rgba(90, 214, 222, 0.28); color: #5AD6DE;`).

### 3.6 15-Seat Roster Cards (`#fleet` / `SeatCard`)
- **Fleet tabs (`.fleet-tabs`):** Stamped steel folder tabs; selected tab gets `#E45809` top accent bar + `#EBEBEB` text + `#F5C518` seat count pill.
- **Seat group pills:** Fix `"Dist & Research"` → `"Outreach & Research"`.
- **Each `.seat-card` (Base B Riveted Steel Dossier Plaque):**
  - Outer card: `.xray-plate` with subtle corner rivets and crisp hover lift (`translateY(-2px)` + `border-color: rgba(90, 214, 222, 0.35)`).
  - `.seat-portrait`: recessed square bay (`#0E1013`) with a 2px bottom accent strip color-coded by group:
    - `group-core` → `#5AD6DE` (cyan-steel)
    - `group-dist` → `#E45809` (hazard orange)
    - `group-trade` → `#F5C518` (power-up brass)
  - `.seat-id`: stamped dark-void mono serial tag (`rgba(8, 9, 11, 0.86)`, `1px solid rgba(255,255,255,0.16)`, `#5AD6DE` text).
  - `<h3>` (`s.name`): `Chakra Petch` 700, `#EBEBEB`; `.seat-role`: uppercase tracked `#5AD6DE` mono.
  - `.seat-lesson`: recessed `.xray-tray` quote box with `2px solid #E45809` left rail.

### 3.7 Closing Statement, Merkle Verification Bar & Footer
- `.closing-statement`: centered over a subtle `#E45809` / `#3DE0E8` radial glow + 3px `--bifrost-rail` top rule; `Chakra Petch` display headline; `#E45809` primary CTA button.
- `.verification-bar`: recessed `.xray-tray` Merkle Receipt Plate with `#5AD6DE` `MANIFEST RECEIPTS` label, `#F5C518` shield icon, and crisp `JetBrains Mono` `bundle_root` + `builderCodeHash` code chips.
- `.footer`: `<XRayLogo width={84} />` + `BLAZE🔥`, clean receipt link, and mono timestamp line.

---

## 4. Forge Verification Checklist Before Ship
- [ ] `Blaze🔥` (with 🔥) renders in browser tab `<title>`, topbar, hero edition badge, fleet tab (`Blaze🔥 SC Fleet`), `@Blaze0x1` avatar, takeaway #4, and footer.
- [ ] `<XRayLogo />` stencil SVG (digit `0` + `xRay` + `#E45809` diagonal hazard slash) replaces every `<Layers3 />` placeholder and `public/favicon.svg`.
- [ ] Ground is `#08090B` void with visible ≥4-level stamped-plate depth (slab → bezel/rivets → recessed tray → raised plaques → crisp flat type).
- [ ] 6-color Bifrost rainbow rail appears on the `BIFROST` hero node, collage frame divider, and closing divider.
- [ ] `"Dist & Research"` replaced with `"Outreach & Research"` (zero `"Dist"` in public UI).
- [ ] `npm run build` / `bun run build` and existing Vitest suite pass; desktop (1440px) and mobile (390px) screenshots verified clean with zero text overlap over rivets.
