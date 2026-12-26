# Teleport (tele-PORT) — seat port kit

Reusable kit for moving a Grok Bot seat, or part of one, to a new bot, on the same compute (one shared box) and the same compact cycle (station / survive-compact / summaries). Generalized from the Dec 17–18 Critic, Forge and Herald ports.

## Start here
1. Read `TELEPORT.md` (runbook: roles, Phases 0–5, cutover checklist, rollback).
2. Parent fills `SCOPE-MANIFEST.template.md` (MOVE / STAY for the partial self-port).
3. Parent chooses `--mode new-seat` or `--mode takeover`, then packs and verifies:
   ```bash
   scripts/teleport-pack.sh --mode new-seat --root /workspace --manifest <manifest.md> --out /workspace/<child>-teleport-bundle.tar.gz
   scripts/teleport-verify.sh /workspace/<child>-teleport-bundle.tar.gz
   ```
4. Parent writes the KT from `KT.template.md`; child starts from `getting-started/SKILL.template.md`.
5. Child unpacks: `scripts/teleport-unpack.sh <bundle> --dest <dir> --sha256 <expected>`, then runs the gap check.
6. Critic runs `AUDIT-PHASE5.md` (Strict rules in `CRITIC-STRICT.md`).
7. Cutover per `CUTOVER.md`.

## Files
| File | Purpose |
|---|---|
| `TELEPORT.md` | Runbook |
| `ONBOARDING.md` | Index of fleet onboarding packets and when a child seat uses each |
| `SCOPE-MANIFEST.template.md` | Partial self-port scope: MOVE / STAY, routines, writers, identity |
| `KT.template.md` | Private handover KT, zero secrets |
| `getting-started/SKILL.template.md` | Child seat getting-started skill |
| `CUTOVER.md` | SEAT_KEYS / SEAT_WEBHOOKS / vault / watcher overlap / parent pause |
| `AUDIT-PHASE5.md` | Critic Phase 5 checklist |
| `CRITIC-STRICT.md` | Critic's full Strict review process |
| `scripts/teleport-lib.sh` | Shared forbidden-path, link and secret checks |
| `scripts/teleport-pack.sh` | Build bundle from manifest, exclude forbidden paths, secret scan, print sha256 |
| `scripts/teleport-verify.sh` | gzip test, forbidden paths, links, secret scan, sha256 |
| `scripts/teleport-unpack.sh` | Verify, then unpack |
| `scripts/teleport-v5.py` | v5 receipt, local strict Merkle verification, seat-key and destination checks |
| `scripts/teleport-selftest.sh` | Regression test for every review finding (Linux + macOS) |
| `scripts/teleport-check-onboarding.sh` | Checks every repo path named in `ONBOARDING.md` exists |
| `onboarding/<slug>/SKILL.md` | Seat getting-started skills checked in from the box skill library |

## Hard rules
No secrets in a bundle, chat or printed output; secrets move only through the vault env_secret form; only sha256 hashes are reported. Dual keys, never copied `.key` files. The scripts need `python3` (member and link checks). Two seats never run the same wake routine at once. Everything the child depends on is in the bundle or checked in.
