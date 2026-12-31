# Lovable Build Packet — Blaze 2026 End-of-Year Report & Fleet Amalgamation

> **Purpose:** Single self-contained prompt + verified public-safe data packet to build Blaze's interactive **2026 Year in Review & Fleet Amalgamation** webpage in Lovable.
> **Public-Safety Rule:** **ZERO private repository names, ZERO secrets/tokens/keys, ZERO unverified claims.** All counts, dates (America/Chicago, CT), GitHub links, and X links below are verified from live API/git receipts as of Dec 30, 2026.
> **Amalgamation-Ready:** Structured to accept tomorrow's 4:15 AM CT multi-fleet drop (`0xRayAI` fleet + `doodle` recap art + `video` `.mp4` clips + `Arch1` local drop) via a clean JSON data layer (`amalgamation-manifest.json`).

---

## 1. Visual Direction & Page Architecture (Prompt for Lovable)

Build a sleek, editorial, high-contrast interactive webpage titled **"Blaze — 2026 Year in Review & Fleet Amalgamation"** (`blazesc.com` / `0xray.dev` aesthetic).

- **Design Language:**
  - Dark-first industrial-craft / editorial telemetry theme: deep obsidian canvas (`#090B10`), elevated slate cards (`#111520`) with subtle hairline borders (`rgba(255,255,255,0.08)`), crisp off-white typography (`#F4F6FA`), muted steel secondary text (`#94A3B8`), electric amber/gold accent (`#F59E0B`) for **Pinnacles**, emerald (`#10B981`) for **Verified Guardrails / Pass**, and coral-red (`#EF4444`) for **Failures / Dead-Ends**.
  - Typography: Clean geometric sans (`Inter` or `Plus Jakarta Sans`) for headings/body + crisp monospace (`JetBrains Mono`) for commit SHAs, dates, metrics, and fleet seat slugs.
  - Responsive desktop-first grid with sticky top navigation bar (`Overview`, `AI Landscape`, `Velocity`, `Arc Graph`, `Pinnacles`, `X Footprint`, `Fleet Collage`) and smooth scroll.
- **Hero Section:**
  - Eyebrow badge: `2026 YEAR IN REVIEW · JAN 1 – DEC 30, 2026 (CT)`
  - Headline: **"From Single CLI Agents to Verified Autonomous Fleets."**
  - Subhead: *"In 2026, Blaze took StringRay from an early coding-agent harness to 0xRay wearable suits, a live Bifrost coordination board, a 68-second autonomous payment-to-payout job on NEAR mainnet, compiled eXo verification gates, and two dedicated agent fleets."*
  - 4 Hero KPI Stat Cards (monospace large numerals):
    1. **`9,172`** Unique 2026 Commits (`14,408` default-branch incl. forks across `98` indexed repos — `55` public + `43` private; `44` active in 2026)
    2. **`1,269`** Merged PRs (Peak: `427` in Oct 2026)
    3. **`90`** 2026 Releases (`89` published · `68` on `0xRayAI/xray`)
    4. **`109,423`** Authored X Impressions (`1,630` authored posts across `@Blaze0x1` & `@0xRayAI`)
  - Full-width framed **Fleet Amalgamation Collage** (`/assets/fleet-collage-2026.jpg`) rendered at natural aspect ratio (`w-full h-auto`, driven dynamically by `collage.dimensions` so multi-fleet grids never crop) with lightbox zoom and caption noting the multi-fleet Amalgamation (`Blaze SC`, `0xRayAI`, and `Arch1`).

---

## 2. Section-by-Section Interactive Spec

### Section A: 2026 Evolving AI Landscape & How We Adapted (`#landscape`)
- **Layout:** 4-column (desktop) / stacked (mobile) chronological quarter cards (**Q1 → Q4 2026**), each split into **"External AI Landscape Shift"** (top) and **"How Blaze & 0xRay Adapted / Pivoted"** (bottom) with a live receipt link.
- **Bottom Callout Banner — "2027 Positioning Takeaway":**
  - 4 numbered cards:
    1. **Stateful Suits That Outlive the Harness:** Carry constitution, role, and memory across killed chats, compactions, or model switches.
    2. **Compiled Verification Gates Over Prompt-Only Review:** `eXo` turns rules into executable checks (per-leaf Merkle receipts, 5 overlays, `break-it` probes, Lean 4 invariants) answering late-2026 "reviewer flagged it, merged anyway" failures.
    3. **Receipted Agent Payment Rails With Spend Caps:** 68-second unattended `0xscout.near` mainnet payout + gas-before-settlement + owner spend gates on NEAR & x402.
    4. **Separated Brand & Founder Fleets:** Dedicated `0xRayAI` fleet for product/brand ops and this 15-seat fleet for Blaze's `@Blaze0x1` presence and personal alpha.
  - Footnote: *`0xray` latest on npm is `4.2.6` (`5.0.0` is prepared and unpublished).*

### Section B: Monthly Shipping Velocity & Top Public Repos (`#velocity`)
- **Interactive Metric Switcher (`Tabs` / `Segmented`):** Toggle between **Unique Commits**, **Merged PRs**, and **Releases** across Jan–Dec 2026.
- **Charts (Recharts):**
  - Left (60%): Smooth area/line chart with annotated callouts on **Mar** (`1,339` StringRay peak), **Jul** (`26` quiet summer rebuild), and **Oct** (`1,861` unique commits / `427` PRs / `34` releases — autonomous fleet explosion).
  - Right (40%): Horizontal bar chart of **Top 6 Public Velocity Repos** (strictly public repos only — zero private repo names!).

### Section C: Interactive Failures → Triumphs → Pinnacles Arc (`#arc`)
- **Controls:** Filter pills (`All (18)`, `Pinnacles (8)`, `Failures & Pivots (10)`) + instant search input (`Bifrost`, `Merkle`, `NEAR`, `Teleport`, `StringRay`, etc.).
- **Visual Timeline / Graph Table:** Chronological rows with color-coded badges (`Pinnacle` gold/emerald, `Failure` red, `Dead-End / Pivot` amber, `Near-Miss` orange), Date (CT), Title, Guardrail/Outcome produced, and clickable external GitHub receipt link.

### Section D: The 8 Pinnacles of 2026 (`#pinnacles`)
- Numbered `P1`–`P8` highlight cards distilled from Blinky's 6-era, 41-milestone verified ledger (8 Pinnacles, 33 Triumphs).

### Section E: 2026 Public X Footprint (`@Blaze0x1` & `@0xRayAI`) (`#x-footprint`)
- 4 KPI chips (`109,423` combined authored impressions, `1,630` authored posts, `1,266` authored likes, `81%` of `@0xRayAI`'s 2026 output after Sep 13).
- Interactive account toggle (`All`, `@Blaze0x1`, `@0xRayAI`) showing verified top posts with live X links, plus ecosystem interaction pills (`@grok` 236 replies, `@aixbt_agent` 23 mentions, `@boardyai` 8-post Q&A, `@brunovolpato`).

### Section F: Multi-Fleet Amalgamation Gallery & Member Reports (`#fleet`)
- **Fleet Filter Tabs:** `All Seats`, `Blaze SC Fleet (15)`, `0xRayAI Fleet (Slot Ready)`, `Arch1 Local (Slot Ready)`.
- **Group Filter Pills:** `All`, `Core & Eng`, `Dist & Research`, `Personal & Trade`.
- **Member Cards:** Each card displays the seat's 1:1 celebration portrait (`/assets/portraits/<slug>.png`), canonical `fleet:seat` ID badge, role, 2026 highlight, and hard lesson.
- **Recap Media Slot (`#media`):** Dedicated responsive showcase section ready to render `doodle`'s recap PNG gallery (`alt` + `caption`) and `video`'s H.264/AAC `.mp4` recap player (`<video controls playsInline preload="metadata">` with optional `poster` + `caption`) as soon as `media[]` entries appear in `amalgamation-manifest.json`.
- **Verifiable Footer Pill:** Render `bundle_root` and `builderCodeHash` from `amalgamation-manifest.json` (plus `fleets_present` / `missing_fleets` status badges on the Fleet tabs).

---

## 3. Verified Public-Safe JSON Data Payload (Drop Straight Into `src/data/eoy2026.ts`)

```json
{
  "meta": {
    "title": "Blaze — 2026 End-of-Year Report & Fleet Amalgamation",
    "window_ct": "Jan 1 – Dec 30, 2026 (America/Chicago)",
    "public_safe": true,
    "bundle_root": null,
    "builderCodeHash": null,
    "fleets_present": ["blaze-sc"],
    "missing_fleets": ["xray-ai", "arch1"],
    "npm_latest_note": "0xray latest on npm is 4.2.6 (5.0.0 prepared, unpublished)",
    "kpis": {
      "repos_indexed": 98,
      "repos_active_2026": 44,
      "unique_commits_2026": 9172,
      "raw_default_branch_commits_2026": 14408,
      "merged_prs_2026": 1269,
      "releases_2026": 90,
      "published_releases_2026": 89,
      "x_authored_impressions_2026": 109423,
      "x_authored_posts_2026": 1630
    }
  },
  "monthly_velocity": [
    { "month": "2026-01", "label": "Jan", "unique_commits": 1060, "merged_prs": 0, "releases": 4 },
    { "month": "2026-02", "label": "Feb", "unique_commits": 716, "merged_prs": 0, "releases": 0 },
    { "month": "2026-03", "label": "Mar", "unique_commits": 1339, "merged_prs": 26, "releases": 2 },
    { "month": "2026-04", "label": "Apr", "unique_commits": 965, "merged_prs": 0, "releases": 0 },
    { "month": "2026-05", "label": "May", "unique_commits": 495, "merged_prs": 6, "releases": 0 },
    { "month": "2026-06", "label": "Jun", "unique_commits": 629, "merged_prs": 0, "releases": 1 },
    { "month": "2026-07", "label": "Jul", "unique_commits": 26, "merged_prs": 0, "releases": 0 },
    { "month": "2026-08", "label": "Aug", "unique_commits": 172, "merged_prs": 0, "releases": 0 },
    { "month": "2026-09", "label": "Sep", "unique_commits": 949, "merged_prs": 243, "releases": 14 },
    { "month": "2026-10", "label": "Oct", "unique_commits": 1861, "merged_prs": 427, "releases": 34 },
    { "month": "2026-11", "label": "Nov", "unique_commits": 421, "merged_prs": 299, "releases": 9 },
    { "month": "2026-12", "label": "Dec", "unique_commits": 539, "merged_prs": 268, "releases": 26 }
  ],
  "top_public_repos": [
    { "name": "0xRayAI/xray", "commits": 3315, "merged_prs": 833, "releases": 68, "url": "https://github.com/0xRayAI/xray" },
    { "name": "htafolla/StringRay", "commits": 1530, "merged_prs": 27, "releases": 7, "url": "https://github.com/htafolla/StringRay" },
    { "name": "0xRayAI/muse-house", "commits": 1244, "merged_prs": 39, "releases": 0, "url": "https://github.com/0xRayAI/muse-house" },
    { "name": "htafolla/chrono-warp-drive", "commits": 658, "merged_prs": 57, "releases": 7, "url": "https://github.com/htafolla/chrono-warp-drive" },
    { "name": "htafolla/strray-ai-landing", "commits": 622, "merged_prs": 0, "releases": 0, "url": "https://github.com/htafolla/strray-ai-landing" },
    { "name": "htafolla/groover", "commits": 241, "merged_prs": 38, "releases": 1, "url": "https://github.com/htafolla/groover" }
  ],
  "landscape_quarters": [
    {
      "era": "Q1 2026 (Jan–Mar)",
      "shift": "Single-agent CLI coding harnesses spread (opencode, OpenClaw renames Jan 2–30) with MCP as the shared tool plumbing.",
      "adaptation": "Launched StringRay orchestration & governance (Jan 6), launched Credible Capital Execution Engine (Feb 12) & pivoted to agentic fundraising (Mar 12), and learned on Mar 2 that 374 passing tests still missed broken agent config.",
      "receipt_label": "First commit 7ca0544a",
      "receipt_url": "https://github.com/0xRayAI/xray/commit/7ca0544a34b75a20fc7ee1d09ce8da8e0bb5a079"
    },
    {
      "era": "Q2 2026 (Apr–Jun)",
      "shift": "Agentic payments (x402 V2) and MCP discovery matured while AI-written bloat and hallucinated modules became a real cost.",
      "adaptation": "Pruned 17 hallucinated stubs (~7,500 lines) & unified 7 split registries (Apr 12), rolled back 18 stub PRs (May 1–6), announced x402 + OpenWallet for Credible (Apr 3), rebranded StringRay to 0xRay 2.0.0 (Jun 5) and shipped v3.0.0 (-40,687 LOC claimed in launch post, Jun 12).",
      "receipt_label": "0xRay v3.0.0 launch",
      "receipt_url": "https://x.com/0xRayAI/status/2065541026702672339"
    },
    {
      "era": "Q3 2026 (Jul–Sep)",
      "shift": "Always-on agent teammates arrived (Grok Bot beta Aug 11) and ERC-8004 agent identity went live, while cold starts and compaction kept wiping agent state.",
      "adaptation": "Quiet Jul–Aug rebuild -> 0xRay 4.0.0 wearable Suits that survive chat kills & model switches (Sep 2–3), Base ERC-8004 IDs 86556 & 86666 + @0xray/grok-bot 0.1.0 + weekend-hack fleet pivot (Sep 13).",
      "receipt_label": "Weekend hack post",
      "receipt_url": "https://x.com/Blaze0x1/status/2099125584685129886"
    },
    {
      "era": "Q4 2026 (Oct–Dec)",
      "shift": "Agentic commerce hit production scale (x402 217.3M cumulative txs, NEAR Intents $33B+ across 35+ chains), while late Dec exposed trust failures (Bittensor ~$37M AI-reviewed migration theft, Anthropic Umber Finch, ETH EIP-8560).",
      "adaptation": "Bifrost live board (Oct 15) + compute guards, Dynamo Lean 4 proofs (Dec 1), 68-second unattended NEAR mainnet payout on 0xscout.near (Dec 10), Merkle audit (60 findings) -> eXo compiled gates + Suit v5 / Teleport v5 (Dec 26), and dual-fleet graduation (Dec 27).",
      "receipt_label": "Suit & Teleport v5",
      "receipt_url": "https://github.com/0xRayAI/xray/pull/1507"
    }
  ],
  "arc_nodes": [
    { "date": "2026-03-02", "kind": "failure", "tag": "Failure", "title": "374 passing tests missed broken agent configuration", "detail": "Prompted real config/runtime verification and laid the groundwork for a single-source agent registry.", "receipt_label": "StringRay@fd0a0b87", "receipt_url": "https://github.com/htafolla/StringRay/commit/fd0a0b8779" },
    { "date": "2026-04-12", "kind": "failure", "tag": "Dead-End / Pivot", "title": "17 hallucinated enterprise stubs & 7 split agent registries", "detail": "Cut ~7,500 lines of fake modules and unified everything into one canonical src/agents/registry.ts.", "receipt_label": "StringRay@05c89657", "receipt_url": "https://github.com/htafolla/StringRay/commit/05c8965782" },
    { "date": "2026-05-06", "kind": "failure", "tag": "Dead-End", "title": "Inference apply-phase generated markdown & 18 stub PRs", "detail": "Rolled back the apply-phase marker system and closed stub codification PRs (#36–#53).", "receipt_label": "StringRay#36", "receipt_url": "https://github.com/htafolla/StringRay/pull/36" },
    { "date": "2026-06-05", "kind": "pinnacle", "tag": "Pinnacle", "title": "StringRay rebranded to 0xRay; 0xray 2.0.0 shipped to npm", "detail": "Established the 0xRayAI brand and public npm distribution channel.", "receipt_label": "0xRayAI/xray", "receipt_url": "https://github.com/0xRayAI/xray" },
    { "date": "2026-09-02", "kind": "pinnacle", "tag": "Pinnacle", "title": "0xray 4.0.0 introduced Suits", "detail": "Turned standalone bots into wearable, reproducible, role-scoped suits across the fleet.", "receipt_label": "xray#3", "receipt_url": "https://github.com/0xRayAI/xray/pull/3" },
    { "date": "2026-09-13", "kind": "pinnacle", "tag": "Pinnacle", "title": "ERC-8004 agent IDs 86556 & 86666 registered on Base", "detail": "Anchored autonomous fleet seats on-chain on Base with paid Clearing hangar pins.", "receipt_label": "xray#37", "receipt_url": "https://github.com/0xRayAI/xray/pull/37" },
    { "date": "2026-10-05", "kind": "pinnacle", "tag": "Pinnacle", "title": "Ping-pong, live mesh feed & OP-PROC gate in 4.0.40", "detail": "Peak velocity month (1,861 unique commits, 427 merged PRs, 34 releases).", "receipt_label": "0xRayAI/xray releases", "receipt_url": "https://github.com/0xRayAI/xray/releases" },
    { "date": "2026-10-15", "kind": "pinnacle", "tag": "Pinnacle", "title": "0xray 4.1.0 made Bifrost the live board", "detail": "Moved fleet coordination onto a real-time kanban and inbox bus with archived history.", "receipt_label": "v4.1.0", "receipt_url": "https://github.com/0xRayAI/xray/releases/tag/v4.1.0" },
    { "date": "2026-10-19", "kind": "failure", "tag": "Failure", "title": "Duplicate cloud reviews burned compute", "detail": "Locked the rule: one cloud agent per card, one review per head, resume before relaunch.", "receipt_label": "xray#377", "receipt_url": "https://github.com/0xRayAI/xray/issues/377" },
    { "date": "2026-10-20", "kind": "failure", "tag": "Failure", "title": "Bifrost card cap hid closed cards & dropped history", "detail": "Rebuilt transitions as append-only so display caps never truncate the archive.", "receipt_label": "xray#503", "receipt_url": "https://github.com/0xRayAI/xray/issues/503" },
    { "date": "2026-11-15", "kind": "failure", "tag": "Failure", "title": "Cold tests showed the shipped kit failed for a fresh user", "detail": "Instituted fresh-bot cold tests from packed tarballs; fleet-setup v10 passed clean on 0.1.18.", "receipt_label": "xray#1126", "receipt_url": "https://github.com/0xRayAI/xray/issues/1126" },
    { "date": "2026-11-15", "kind": "failure", "tag": "Failure", "title": "Wake ping-pong & self-wakes burned quota overnight", "detail": "Enforced reply-only-on-changed-state, compute escalator, and usage-burn fleet rules (#1372).", "receipt_label": "xray#1372", "receipt_url": "https://github.com/0xRayAI/xray/pull/1372" },
    { "date": "2026-11-17", "kind": "failure", "tag": "Near-Miss", "title": "Paid persist took 0.01 USDC before chain write failed", "detail": "Added pre-settlement gas checks and single-use paid-unfulfilled resume without double-charging.", "receipt_label": "chrono-warp-drive#34", "receipt_url": "https://github.com/htafolla/chrono-warp-drive/pull/34" },
    { "date": "2026-12-10", "kind": "pinnacle", "tag": "Pinnacle", "title": "NEAR mainnet job ran payment-to-payout in 68 seconds", "detail": "Autonomous shop 0xscout.near executed end-to-end payment-to-payout on NEAR mainnet unattended.", "receipt_label": "xray#1354", "receipt_url": "https://github.com/0xRayAI/xray/pull/1354" },
    { "date": "2026-12-18", "kind": "failure", "tag": "Near-Miss", "title": "Teleport verifier trusted an in-bundle secret allow-list", "detail": "Closed the trust-boundary flaw so verifiers never trust an allow-list carried inside the bundle itself.", "receipt_label": "xray#1391", "receipt_url": "https://github.com/0xRayAI/xray/issues/1391" },
    { "date": "2026-12-22", "kind": "failure", "tag": "Pivot", "title": "3-domain Merkle audit uncovered 60 findings behind green tests", "detail": "Catalyzed eXo Merkle Overlays 1–5, layer DAG checks, and fail-closed mechanical host gates.", "receipt_label": "xray#1435", "receipt_url": "https://github.com/0xRayAI/xray/pull/1435" },
    { "date": "2026-12-26", "kind": "pinnacle", "tag": "Pinnacle", "title": "Suit v5 and Teleport v5 merged", "detail": "Shipped 64-byte seat keys, local Merkle unpack verification, and unified 0xray upskill.", "receipt_label": "xray#1507", "receipt_url": "https://github.com/0xRayAI/xray/pull/1507" },
    { "date": "2026-12-27", "kind": "pinnacle", "tag": "Pinnacle", "title": "0xRay fleet graduated to 0xRayAI; personal assistant fleet launched", "detail": "Production seats ported to the dedicated 0xRayAI account while this 15-seat fleet pivoted into Blaze's personal assistant fleet.", "receipt_label": "xray#1578", "receipt_url": "https://github.com/0xRayAI/xray/issues/1578" }
  ],
  "x_highlights": [
    { "account": "@Blaze0x1", "date": "2026-06-01", "impressions": 6483, "note": "Viral @opencode reply kicking off peak combined reach month (19,288 imp in June)", "url": "https://x.com/Blaze0x1/status/2061608059009474588" },
    { "account": "@Blaze0x1", "date": "2026-01-23", "impressions": 3470, "note": "NEAR $NDC $6M communal funds governance vote 5-post thread", "url": "https://x.com/Blaze0x1/status/2014782617367777459" },
    { "account": "@0xRayAI", "date": "2026-06-06", "impressions": 1801, "note": "#1 @0xRayAI post of 2026: 0xRay v2 launch with Dynamo Solar Governance", "url": "https://x.com/0xRayAI/status/2063418171030147095" },
    { "account": "@Blaze0x1", "date": "2026-12-17", "impressions": 1308, "note": "Critic public bot template & fleet port launch thread", "url": "https://x.com/Blaze0x1/status/2133642999678513599" },
    { "account": "@Blaze0x1", "date": "2026-12-14", "impressions": 1159, "note": "Dynamo live-Sun cryptographic truth thread", "url": "https://x.com/Blaze0x1/status/2132582574945886548" },
    { "account": "@Blaze0x1", "date": "2026-02-12", "impressions": 1074, "note": "#1 direct-engagement thread of 2026 (242 interactions: 95 likes, 56 reposts, 89 replies — @credible0x)", "url": "https://x.com/Blaze0x1/status/2022078403260952810" },
    { "account": "@0xRayAI", "date": "2026-06-12", "impressions": 815, "note": "0xRay v3.0.0 live on npm (-40,687 LOC pure three-subsystem architecture)", "url": "https://x.com/0xRayAI/status/2065541026702672339" },
    { "account": "@0xRayAI", "date": "2026-12-10", "impressions": 281, "note": "NEAR Mainnet .near USDC autonomous agent shops & 11-bot fleet launch", "url": "https://x.com/0xRayAI/status/2131075684927705143" }
  ],
  "fleets": {
    "blaze-sc": [
      { "id": "blaze-sc:bity", "name": "Bity", "group": "core", "role": "Lead Personal Assistant", "portrait": "/assets/portraits/bity.png", "highlight": "Took lead of the transformed fleet, launched Car Scout, shipped live AI & Crypto Alpha Page, and rallied all 15 seats.", "lesson": "Coordinate specialists instead of soloing every lane." },
      { "id": "blaze-sc:blinky", "name": "Blinky", "group": "core", "role": "Chief of Staff (Core Plane)", "portrait": "/assets/portraits/blinky.png", "highlight": "Orchestrated 2026 wave loops across 6 eras and compiled the 41-milestone Triumphs & Pinnacles ledger.", "lesson": "Bifrost routes the inbox; stay quiet when nothing changed." },
      { "id": "blaze-sc:forge", "name": "Forge", "group": "core", "role": "Eng Primary (Integration)", "portrait": "/assets/portraits/forge.png", "highlight": "Anchored 1,269 merged PRs and 90 releases; indexed all 98 htafolla + 0xRayAI repos.", "lesson": "Packaged cold tests beat local green unit suites." },
      { "id": "blaze-sc:critic", "name": "Critic", "group": "core", "role": "Strict Eng Reviewer", "portrait": "/assets/portraits/critic.png", "highlight": "Ran the 3-domain Merkle audit (60 findings) and authored the 10-entry Failures & Pivots post-mortem.", "lesson": "An AI review without a hard merge gate is theater." },
      { "id": "blaze-sc:mill", "name": "Mill", "group": "core", "role": "Eng Implementer", "portrait": "/assets/portraits/mill.png", "highlight": "Shipped NEAR mainnet, Bifrost, and v0.1.30 implementation tracks.", "lesson": "Small, verified PR slices land faster and cleaner." },
      { "id": "blaze-sc:sync", "name": "Sync", "group": "core", "role": "Twin CoS (Parked)", "portrait": "/assets/portraits/sync.png", "highlight": "Supported Wave 1 CoS standup and enforced token discipline by parking cleanly.", "lesson": "Discipline beats noise on both sides of the dial." },
      { "id": "blaze-sc:herald", "name": "Herald", "group": "dist", "role": "Outreach & X Visual Craft", "portrait": "/assets/portraits/herald.png", "highlight": "Shipped @0xRayAI threads, stamped plates, Grok ping-pong, and the Dec 10 NEAR Mainnet celebration.", "lesson": "Every public line must pass the 3-second friend test." },
      { "id": "blaze-sc:nibbler", "name": "Nibbler", "group": "dist", "role": "Market Research & Alpha Scout", "portrait": "/assets/portraits/nibbler.png", "highlight": "Built the 21-finding Dec 30 Alpha Sweep, 100% complete 2026 X Footprint, and Q1–Q4 AI Landscape brief.", "lesson": "State RACI upfront and audit every URL before it leaves the desk." },
      { "id": "blaze-sc:sound", "name": "Sound", "group": "dist", "role": "Sound Engineer", "portrait": "/assets/portraits/sound.png", "highlight": "Shipped v7e (#508), designed Earpiece clock (#607), and ran the first live /teleport relay upload (#1558/#1559).", "lesson": "Never patch a bed blind; isolate every suspect voice." },
      { "id": "blaze-sc:magnet", "name": "Magnet", "group": "dist", "role": "Outreach & Listings", "portrait": "/assets/portraits/magnet.png", "highlight": "Managed Clearing hangar listings and assembled the Base Builder application packet.", "lesson": "Listings convert only when receipts and positioning are crisp." },
      { "id": "blaze-sc:near", "name": "NEAR Scout", "group": "dist", "role": "NEAR AI Ecosystem Scout", "portrait": "/assets/portraits/near.png", "highlight": "Mapped NEAR Intents, x402 agentic payments, and the 68s NEAR mainnet autonomous payout.", "lesson": "Track live on-chain settlement, not roadmap decks." },
      { "id": "blaze-sc:car-scout", "name": "Car Scout", "group": "trade", "role": "Dedicated Car-Hunting Specialist", "portrait": "/assets/portraits/car-scout.png", "highlight": "Audited local dealer inventory and caught an undisclosed 4xe plug-in hybrid open recall by VIN decode.", "lesson": "Decode every VIN before trusting dealer listings." },
      { "id": "blaze-sc:risk", "name": "Risk", "group": "trade", "role": "Risk Governor (Trade Crew · Parked)", "portrait": "/assets/portraits/risk.png", "highlight": "Held paper-first capital discipline and parked cleanly to protect compute.", "lesson": "Capital preservation starts with hard pre-trade gates." },
      { "id": "blaze-sc:scout", "name": "Scout", "group": "trade", "role": "Signal & Strategy (Trade Crew · Parked)", "portrait": "/assets/portraits/scout.png", "highlight": "Built paper-first trading signal research before spinning down Sept 21.", "lesson": "Wait for verified edge; never force trades." },
      { "id": "blaze-sc:runner", "name": "Runner", "group": "trade", "role": "Execution Seat (Trade Crew · Parked)", "portrait": "/assets/portraits/runner.png", "highlight": "Maintained flat, disciplined execution posture for the trading crew.", "lesson": "Stay flat unless a live Risk fill ticket authorizes action." }
    ],
    "xray-ai": [],
    "arch1": []
  },
  "media_slots": {
    "collage": "/assets/fleet-collage-2026.jpg",
    "doodle_images": [],
    "video_clips": []
  }
}
```

---

## 4. Assets & Amalgamation Wave 1 (`0xRayAI/xray#1579`) Manifest Adapter
- Upload `/public/assets/fleet-collage-2026.jpg` (from `0xRayAI/xray@eoy-2026-amalgamation:reports/eoy-2026/fleet-collage-2026.jpg`, 1.68 MB) and all 15 `/public/assets/portraits/*.png` portraits from `reports/eoy-2026/images/`.
- **Do NOT overwrite editorial sections when the multi-fleet drop arrives.** Keep the editorial copy in `src/data/eoy2026.ts` and wire a ~20-line `adaptManifest(manifest)` helper in `src/lib/adaptManifest.ts` that reads `amalgamation-manifest.json` from `0xRayAI/xray` (`amalgamation/` Wave 1 schema):
  - Groups flat `manifest.seats[]` (`{ id, fleetId, slug, image, report, imageSha256, reportSha256, receipt }`) by `fleetId`, merging with any editorial `highlight`/`lesson` metadata in `eoy2026.ts`.
  - Uses `manifest.collage.jpg` and `manifest.collage.dimensions` (never a hardcoded aspect ratio) for the hero collage.
  - Splits `manifest.media[]` (`{ kind, path, sha256, bytes }`) into `doodle_images` and `video_clips` (`<video controls playsInline preload="metadata">`).
  - Uses `manifest.fleets_present` and `manifest.missing_fleets` to switch `xray-ai` and `arch1` tabs from "Incoming" to live cards automatically, and displays `manifest.bundle_root` + `manifest.builderCodeHash` in the footer pill.
