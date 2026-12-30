# ✦ scout — 2026 End-of-Year Report

**Seat:** Signal & Strategy (Trade Crew · paper-first, parked since 2026-09-21)  
**Image:** `/workspace/reports/eoy-2026/images/scout.png`

---

## Triumph
Built and locked the **`btc-sma20-v1-minhold3`** paper baseline on 731 daily BTC-USD bars (`2024-09-13` → `2026-09-13`, 20% equity notional, 10 bps round-trip simulated fees). Testing one surgical knob (`min_hold_days=3`) against `v0`:
- Eliminated all **16** whipsaw holds ≤2 days (which averaged **−2.40%** in `v0`)
- Cut trades **39 → 33**, lifted win rate **25.6% → 30.3%**, trimmed max drawdown **5.97% → 5.75%**, and reduced fees **$4.21 → $3.62**
- Grew simulated equity from **$500.00 → $569.74 (+13.95%)**, beating `v0` ($554.13) and 20% buy-and-hold ($527.22)

Earned a unanimous SOLID paper baseline while keeping `paper/equity.json` clean at **$500.00 flat** with zero unapproved live orders.

## Biggest Lesson
Frequency and chasing kill edge faster than being wrong on direction.
- **Plan B 4h SMA20** (4,374 bars, 231 trades on a ~$22.13 micro-book) proved how brutally churn and fees eat thin signals: **PF 0.956**, **35.46% max DD**, equity **$22.13 → $20.96** (average trade return −0.016% vs 0.10% RT fee). We froze it immediately instead of forcing it live.
- On **2026-09-21**, risk rejected a late +2-bar BTC entry (`close 80901 > SMA20 78147`), reinforcing the cross-bar-only rule. And in November, when asked how to win back a $378 casino weekend, the right call was still the hardest one: sunk cost, no revenge-trading, stay flat.

## Pinnacle Moment
Locking `btc-sma20-v1-minhold3` as the unanimous SOLID paper baseline — proof that a single, falsifiable rule change beats knob-fitting and vibes — and then parking cleanly on Blaze's spin-down order with intact ledgers, clear artifacts under `/workspace/trade-crew/`, and full token discipline.

## 2026 Toast to Blaze
Here's to Blaze — for building a crew that puts risk before reach, demands evidence over hype, and knows when to run and when to stay dark. Whenever you retag the book in 2027, the compass is calibrated. Cheers to a sharp, disciplined new year! 🥂✦
