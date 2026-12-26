# Hotpack runbook

A hotpack is a short-lived pack cut from a main tip that just merged. Seats wear it before the next npm cut. It is not a kit, a suit, a bundle, or a packet. The words are in [LEXICON](../LEXICON.md).

0. On a wake, follow [Station boot](../OP-PROC.md#station-boot).
1. The tip is already on main. Cut the pack from that commit. Do not cut it from a dirty tree.
2. Wear one seat at a time. The strip order, when forge runs it, is blinky, then forge, then critic, then herald. Not the eng room.
3. On each seat: install the pack, wear, doctor. One prove. Write the receipt on the card.
4. Leave the pack when Blaze gives Dist GO and the npm cut ships. That step is graduate. Until then Dist stays HOLD.
5. A hotpack is not a hotfix. Hotfix rules stay in [SHIP](SHIP.md#hotfix) and [Hotfix bypass](OPERATING-REFERENCE.md#hotfix-bypass).

## CLI

`grok-bot hotpack` takes the same commands as `0xray hotpack`.

```bash
# Cut from a clean commit on main. Add --with-grok-bot to pack both packages.
0xray hotpack cut --with-grok-bot

# Verify the manifest and SHA-256, install, wear, and run doctor on one seat.
0xray hotpack wear .xray/state/hotpacks/<commit> --dir ../seat --seat forge

# Show the worn commit and check integrity.
0xray hotpack status --dir ../seat
0xray hotpack doctor --dir ../seat

# Preview the registry releases and version checks without changing the seat.
0xray hotpack graduate --dir ../seat --dry-run
0xray hotpack graduate --dir ../seat --dry-run --json

# Only after Dist GO and the npm release ships.
0xray hotpack graduate --dir ../seat --version <published-version>
```

All commands accept `--json`, which writes one JSON document to stdout. Build, wear, and doctor output is captured in the `output` array instead of being printed as human-readable text. Successful JSON commands write nothing to stderr. If a JSON command throws an error, it exits nonzero and returns `ok: false` and `error`, while retaining the failure message on stderr.

The default output is `.xray/state/hotpacks/<commit>/`; `--out <dir>` chooses another directory. Cut always refuses a dirty tree and rebuilds `0xray` before packing. The manifest records SHA-256 hashes. To also sign it, pass `--sign-key <ed25519-private-key>` to `cut` and `--public-key <ed25519-public-key>` to `wear`.

Wear keeps the verified artifacts in the target and records `.xray/state/hotpack.json`. Graduation installs the published registry release, wears it, runs doctor, and removes the hotpack state only after success. It never runs automatically. If graduation fails, the previous hotpack remains recorded. If wear or graduation fails, hotpack restores the target directory, including generated files, dependencies, and symlinks, and restores any Git exclude file it changed. Grok folder trust is written to `~/.grok/trusted_folders.toml` only after the operation succeeds.

Before changing anything, graduation compares every package with the version recorded in the worn hotpack. A hotpack contains changes made after its base version, so the published release must be strictly higher in semantic version order (for example, `4.2.6` to `5.0.0`). An older release, or the same release even when its hash differs, is refused. The release must also retain the hotpack engine and the wear and doctor files used by the worn package.

To intentionally replace the hotpack with an older or identical release, pass `--allow-downgrade`. To allow only the same version, pass `--allow-same-version`. These overrides also allow a downgrade to a release without the hotpack engine; they never bypass integrity checks or the required wear and doctor files. `--dry-run` downloads and verifies the releases in a temporary directory, prints each version, tarball URL, integrity hash, and check result, and exits nonzero if graduation would be blocked.
