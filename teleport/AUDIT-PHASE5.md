# Critic Phase 5 — Teleport port audit (Strict)

Critic runs this before any cutover of routines. Verdict is **PASS** or **FAIL** only. Critic never implements. Never hold silently: a FAIL lists each item, its owner (@mention) and what closes it.

Inputs: bundle `<child>-teleport-bundle.tar.gz`, scope manifest, KT, child getting-started skill, Mac copies.

## Checklist

1. **Diff stat / inventory first.** `tar -tzvf <bundle>` and compare against the manifest MOVE list. Every MOVE file is present; no STAY file and no unlisted bloat is present.
2. **gzip integrity.** `gzip -t <bundle>` passes.
3. **Forbidden paths = zero** (case-insensitive, including backup suffixes such as `.key.bak` and `.pem.bak`). No `.key`, `*.pem`, `.env` with values, `node_modules`, `seat-keys/`, `ops/private/`, browser profiles, `.git`.
4. **No symlinks out of the tree.** No absolute or escaping links, no absolute or `..` member paths.
5. **Secret scan clean.** (Includes prefixed `*_PRIVATE_KEY` base64 assignments, `*_KEY/*_SECRET/*_TOKEN` values, `SEAT_KEYS` hex and bare 64-hex lines; labelled sha256 hashes are allowed. Allowed paths come **only** from `--allow-secret <path>` passed explicitly on the `teleport-verify.sh` command line. The auditor passes the same paths pack was allowed, explicitly; a `.teleport-allow-secret` shipped inside the bundle is an informational receipt only (printed as `INFO bundle receipt ...`) and never clears a finding.) Content scan finds no PEM blocks, tokens, JWTs or secret assignments. Findings are reported by path and rule only.
6. **sha256 byte-for-byte.** Box sha256 = Blaze's Mac `shasum -a 256` = the sha256 written in the KT.
7. **KT complete.** Identity and role slice, owner, standing rules, inventory, routine list with MOVE/STAY, cursors, bundle path + sha256, unpack map, fresh-key steps (hash only), secrets by name and load path, cutover plan, watcher overlap rule, boot checklist. Zero secrets.
8. **Getting-started skill clean.** Generic, no private IDs, webhook URLs, tokens or PEMs; tells the child to make its own key and report only the hash.
9. **Scope manifest sound (partial self-port).** Every routine/skill/ops file/card on exactly one side; one writer per shared file; child has its own key, routine and label.
10. **Gap check.** Missing items are classed as never-existed (with source evidence) or real transport misses; only real misses were re-sent.
11. **No box-only proof.** Everything the child depends on is in the bundle or checked into a repo; secrets referenced only by name and load path.
12. **Cycle alignment.** KT states station on every wake, one house TRACKS path, survive-compact after summaries.

Run:
```bash
teleport/scripts/teleport-verify.sh <bundle> --sha256 <expected from KT> [--allow-secret <path>]...   # pass each allowed path explicitly
tar -tzvf <bundle>
# on Blaze's Mac:
shasum -a 256 /Users/blaze/<bundle>
```

## Verdict format
```
Teleport Phase 5 — <child> — PASS | FAIL
Bundle: <bytes> bytes, sha256 <hex> (box) = <hex> (Mac)
Checks 1-12: <one line each, only findings CI/scripts can't prove>
FAIL items: <item> — owner @<seat> — closes when <condition>
Next owner: @<seat>
```
