# 0xRay Brand Standard

Owner: 0xRay Voice. This is the only brand standard for 0xRay, covering video, stills, plates, sites and X. Updated Dec 31, 2026.
Source of truth for type and color: the live kit at https://0xray.dev/kit/tokens.css and https://0xray.dev/kit/plate.css (verified Dec 31, 2026). If this doc and the kit ever disagree, the kit wins, and you flag the difference to Voice.

## 1. The bar
Blaze's bar is **Design. Crisp. Professional. Eye Popping.** Score each of the four from 1 to 5 against top studio work. A score under 4 on any of them is NOT PASS. Following the rules is only the floor. Every beat has to stay consistent with the others, and the narration has to say every word in full.

## 2. Name and wordmark
- Write **0xRay** with a digit zero, a lowercase x, and a capital R. It is never OxRay, 0XRay or Oxray.
- It is spoken **"X-Ray"**.
- The zero must be a true digit zero that looks different from the letter O. If the font doesn't make that clear, use a slashed or dotted zero.
- The **1 in Arch1** must never read as a lowercase l.
- Pronunciation for every name lives only in the lexicon [`docs/brand/pronunciation.json`](pronunciation.json). Don't copy respellings anywhere else. Feed narration to TTS as the lexicon's respellings. Captions keep the normal spelling.

## 3. Type (from the live kit)
| Role | Face | Weight | Size guide |
|---|---|---|---|
| Titles | Black Ops One | 400 | Large display, about 90px on a 1280×720 plate |
| Stamps, kickers, beats | Chakra Petch | Bold 700 | 26–40px, uppercase, tracked 0.03–0.12em |
| Body | Barlow Condensed | SemiBold 600 and Bold 700 | 18px base on the web |

Headline rules (Dec 31, from the v3 recap stills):
- Black Ops One stays the headline face, because it's the live 0xray.dev title face. Keep each title to one to three words.
- Cap it at the kit scale: 90px on 1280×720, which is 135px on 1920×1080. Don't go bigger, because the stencil cuts get busy over painterly art.
- A longer title splits in two. The lead word goes into the Chakra Petch kicker (for example, NEXT), and the title keeps the rest (Teleport + Upskill).
- Every frame in a piece uses the same position and alignment for the kicker, title and subline: left-aligned in the upper-left safe area.
- Neither brand face tells 0 from O, so place the 0xRay wordmark as the logo art. When it has to be typed, draw a slash through the zero.
- Put a soft dark scrim behind the type when the art behind it is busy.

Font files live under `https://0xray.dev/assets/fonts/` (BlackOpsOne-Regular.ttf, ChakraPetch-Bold.ttf, BarlowCondensed-SemiBold.ttf, BarlowCondensed-Bold.ttf). Inter and Inter Tight are retired for brand art.

## 4. Color (from the live kit)
- Background `#04060C`, panel `#080C14`
- Ink `#ECEEEC`, text `#E6EBFF`, muted `#A8B2BC`
- Cyan `#5AD6DE`, cyan-dim `#164E58`, glow cyan `#78E1FF`
- Gold glow `#FFD166`, teal `#58D2B4`
- Metal `#242628`, raised metal `#3A3C40`, edge `#5C6066`
- Bifrost rainbow: `#EB3434 → #F58C1E → #F5DC28 → #3CC85A → #328CF5 → #9646E6`. Use it only for Bifrost.

## 5. Imagery
- Bots wear the suited look: heroic three-quarter bust, rain-slicked dark obsidian faceted armor, and visor hardware unique to each bot. Each bot carries an icon-only role emblem on the wearer's right breast. No words on armor or visors. Never use generic stock robots.
- Every bot and ship gets its own named, bold image. Cool names and cool imagery beat descriptive labels.
- Video means real motion. A slideshow of stills with slow pans and zooms fails Professional.
- Keep one headline style for the whole piece. Don't change box, border or text color from beat to beat.
- Public images are committed to the public repo 0xRayAI/xray.

## 6. Text QA
Check text on the rendered pixels, at full size and again at 480px wide. Check every spelling against section 2. Make sure the zero and the 1 hold up at small sizes.

## 7. Voice (copy)
- Plain words a newcomer understands. Peer-to-peer framing, never "platform".
- Only live, sourced claims. Don't claim compaction proofs or mention a preCompact hook, and don't use "emerged".
- No hashtags and at most one emoji per post: ⚡ for the brand, 🐦‍🔥 for Pulsar posts.
- No template version labels in public copy. Small version numbers are fine in on-screen headlines; never speak them in narration.
- Words 0xRay owns: suits, wear and unwear, cold start, scar tissue, verify. Explain them the first time an outsider sees them.
- The full X voice rules are in the 0xray-x-voice skill.
