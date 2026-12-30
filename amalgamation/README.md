# Amalgamation — cross-fleet merge & synthesis kit

Merges member reports, portraits and media dropped by several independent fleets into one verified manifest and one stitched collage. Generic and config-driven: fleets, drop folders, lanes, title, privacy denylist and media caps all come from an `amalgamation.json` file. Nothing about a specific team or event is hardcoded.

Sits beside `teleport/`: teleport moves seats between fleets; amalgamation merges what those fleets produce.

## Quickstart

```bash
cp amalgamation/templates/amalgamation.example.json ./amalgamation.json   # edit fleets/title
# each fleet writes drops/<fleet-id>/images/<slug>.png and drops/<fleet-id>/members/<slug>.md
node amalgamation/bin/amalgamate.mjs validate --config amalgamation.json --root .
node amalgamation/bin/amalgamate.mjs build    --config amalgamation.json --root . --out ./out
node amalgamation/bin/amalgamate.mjs probe
```

Requires Node 20+ and `python3` with Pillow.

## Drop contract

```
<root>/
  amalgamation.json
  drops/<fleet-id>/
    drop.json                 optional; declares "fleet" for ownership checks
    images/<slug>.<png|jpg|jpeg|webp>
    members/<slug>.md
    receipts/<slug>.json      written by build
    media/doodle/…  media/video/…   optional, per mediaDirs
```

Each fleet writes only inside its own `dropDir`, so fleets never collide. A fleet whose drop folder is absent or has no seats is listed in `missing_fleets`; the build still succeeds for the fleets that are present.

## Commands

| Command | What it does |
|---|---|
| `validate --config <path> --root <dir> [--range <base>..<head>] [--fleet <id>]` | Secret/privacy scan (staging tree, plus every commit in `--range`), path containment, seat ids, image checks, stored receipt checks. Exit 1 on any finding. |
| `build --config <path> --root <dir> [--out <dir>] [--dedupe keep-both-badged\|prefer-last]` | Runs `validate` first, writes per-seat receipts, stitches the collage, writes `amalgamation-manifest.json`. |
| `probe` | Runs the 5 break-it probes and prints a pass/fail receipt. |

`EXO_BASE=<ref>` or `--exo-base <ref>` runs the command from `amalgamation/` as it exists at that trusted commit (`git archive`), never from the checked-out branch.

See `KIT.md` for the receipt spec, gate rules and probe list.
