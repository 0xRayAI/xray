# Amalgamation kit contract

## Config (`templates/amalgamation.example.json`)

| Key | Meaning |
|---|---|
| `title`, `subtitle` | Collage header text |
| `fleets[]` | `{ id, label, dropDir, order }`; `id` matches `[a-z0-9][a-z0-9._-]*` |
| `lanes[]` | Optional synthesis files (`{ id, path }` or string), looked up at root and in each drop |
| `mediaDirs[]` | Optional media folders inside each drop |
| `dedupeMode` | `keep-both-badged` (default) keeps `fleet-a:x` and `fleet-b:x` as separate badged tiles; `prefer-last` keeps the seat from the highest-`order` fleet |
| `privacyDenylist[]` | Filename globs that must never be published |
| `mediaCaps` | `jpgMaxBytes`, `minDim`, `maxPixels`, `allowedImageExts`, `allowedVideoExts` |
| `telemetry` | Optional repo-index JSON path; summarized with commit dedupe |

## Single-owner rules (`lib/owners.mjs`)

- `canonicalizeSeatId` — canonical `<fleet>:<slug>`, duplicate and dedupe rules.
- `dedupeCommitMetrics` — `unique_commit_shas` union vs raw per-repo totals.
- `assertPublicSafe` — forbidden files (`.env`, `.env.*`, `*.key`, `*.pem`, `*.p12`, `*.pfx`, `id_rsa*`, `id_ed25519*`), privacy denylist, secret patterns (PEM headers, forge tokens, `sk-`, chat tokens, cloud access key ids, `*_KEY`/`*_SECRET`/`*_TOKEN` assignments with real values, bare 64-hex keys). Hash fields (`sha256`, `itemHash`, `artifactHash`, `builderCodeHash`, `bundle_root`) are not flagged.
- `assertMediaCaps` — `min(w,h) >= minDim`, `w*h <= maxPixels`, collage JPEG `<= jpgMaxBytes`, allowed extensions.

## Per-seat receipts

`drops/<fleet>/receipts/<slug>.json`:

```json
{ "id": "<fleet>:<slug>", "itemHash": "…", "artifactHash": "…", "builderCodeHash": "…", "verifiedAt": "…" }
```

- `itemHash`: SHA-256 of canonical JSON `{ id, fleetId, slug, imageRel, reportRel }`.
- `artifactHash`: SHA-256 of portrait bytes + report bytes.
- `builderCodeHash`: SHA-256 over the sorted `amalgamation/lib/*` + `amalgamation/bin/*` files only.
- A seat receipt must not carry `root`, `manifest_root` or `bundle_root`; `validate` rejects it if it does.
- Changing one seat's portrait or report expires only that seat's receipt. `validate` reports `expired` per seat and does not fail on expiry; the next `build` reseals it.
- `bundle_root` (SHA-256 of the sorted seat, lane and media hashes) appears only in `amalgamation-manifest.json`.

## Scans

- Staging tree (default): walks `--root`, resolves every path with `realpath` and rejects anything that escapes root (including symlinks), checks filenames of all files and content of text files. `--fleet <id>` limits the walk to that fleet's drop and checks `drop.json` ownership.
- Commit range (`--range <base>..<head>`): inspects every added or modified blob in every commit of the range, so a secret added and later deleted is still caught.

## Outputs

`amalgamation-collage.png`, `amalgamation-collage.jpg` (quality stepped 92 → 85 → 78 → 70 until `<= jpgMaxBytes`), and `amalgamation-manifest.json` with `bundle_root`, `missing_fleets`, `seats[]`, `lanes[]`, `media[]`, `telemetry_summary`, `collage`.

## Break-it probes (`probes/run-probes.mjs`)

1. Secret committed mid-branch and deleted later is caught by the range scan; privacy denylist blocks a denylisted file.
2. Symlink inside a drop pointing outside root is rejected.
3. Truncated image, image over `maxPixels`, and image under `minDim` are rejected naming the file.
4. Duplicate `fleet:seat` is rejected; badged cross-fleet same slug succeeds.
5. Mutating one seat expires only its receipt; a seat receipt carrying `root` is rejected.
6. A secret added only in a merge resolution (evil merge) and deleted later is caught by the range scan; merge commits are diffed against each parent.

Each probe checks a clean fixture passes first, then that the break fails closed and leaves no combined output.

## Tests

```bash
node --test amalgamation/test/amalgamation.test.mjs
node amalgamation/bin/amalgamate.mjs probe
```

CI runs both in the `Amalgamation kit` job of `.github/workflows/mill-ci.yml`, and `CI Summary` requires it. `--range` and `--exo-base` refuse refs that start with `-` or `.`.
