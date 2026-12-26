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

# Only after Dist GO and the npm release ships.
0xray hotpack graduate --dir ../seat --version <published-version>
```

The default output is `.xray/state/hotpacks/<commit>/`; `--out <dir>` chooses another directory. Cut always refuses a dirty tree and rebuilds `0xray` before packing. The manifest records SHA-256 hashes. To also sign it, pass `--sign-key <ed25519-private-key>` to `cut` and `--public-key <ed25519-public-key>` to `wear`.

Wear keeps the verified artifacts in the target and records `.xray/state/hotpack.json`. Graduation installs the published registry release, wears it, runs doctor, and removes the hotpack state only after success. It never runs automatically. If graduation fails, the previous hotpack remains recorded. If wear or graduation fails, hotpack restores the target directory, including generated files, dependencies, and symlinks, and restores any Git exclude file it changed. Grok folder trust is written to `~/.grok/trusted_folders.toml` only after the operation succeeds.
