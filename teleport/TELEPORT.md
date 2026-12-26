# Teleport — seat port runbook (tele-PORT: port is the core)

Teleport is a reusable kit for moving a Grok Bot seat, or **part** of one, to a new bot. It is built from the proven Dec 17–18 ports (Critic, Forge, Herald) and adds the **partial self-port**: a parent seat spins up a child bot and ports a slice of its own role into it. The goal is the **same compute** (one shared box) and the **same compact cycle** (one station / survive-compact / summary rhythm) across parent and child.

Version: 1.0 · 2026-12-18 · written by Critic (OG Blaze SC fleet) for the new Forge on the 0xRayAI fleet.

## 1. What Teleport moves, and what it never moves

| Moves (files, in the bundle) | Rides beside the bundle (private, no secrets) | Never moves |
|---|---|---|
| Suit slice, ops files, skills, OP-PROC reference copies, cursors, drafts, the scope manifest | Private Handover **KT** (`KT.template.md`), pasted to the child on turn 1 | Seat `.key` files, GitHub App PEMs, `.env` values, webhook secrets, tokens, `node_modules`, browser profiles |
| Child getting-started skill (public, generic) | Public template (generic role + 0xRay, no private IDs) | Anything that only exists on one box and is not checked in |

Secrets move **only** through the Grok Bot vault env_secret form. Only **sha256 hashes** are reported. Blaze generates new GitHub App PEMs himself.

## 2. Roles

| Role | Does | Does not |
|---|---|---|
| **Parent** (e.g. new Forge on 0xRayAI) | Writes the scope manifest, inventories, packs, writes the KT, runs the gap check, keeps the STAY slices | Does not copy its key; does not pause a watcher before the child confirms |
| **Child** (new bot) | Imports template, reads KT, unpacks, ingests, generates its **own** seat key, reports only its sha256, sets label, aligns station/compact cycle, confirms watchers | Does not reuse the parent key; does not print secrets |
| **Critic** | Phase 5 Strict audit (`AUDIT-PHASE5.md`); reviews the port PR | Never implements, merges, or flips Railway |
| **Forge (transport owner)** | Builds/sends transport, does the Railway `SEAT_KEYS` / `SEAT_WEBHOOKS` flips with Critic | Does not hand seat keys to cloud agents |
| **Blaze (owner)** | Human-only steps: import the template, paste the KT, generate PEMs, paste webhook secrets into the vault | Is not in the loop for routine reviews or the flips ("i am not flipping anything, you and forge are", Dec 17) |

## 3. Partial self-port rules

1. **Scope manifest first.** `SCOPE-MANIFEST.template.md` names exactly which role slices, routines, skills, ops files and board cards **MOVE** to the child and which **STAY** with the parent. Every routine and card appears once, on one side. A slice with no owner is a gap.
2. **Shared compute.** Parent and child share the box filesystem and suit paths (e.g. both read `/workspace/<parent>-suit`). They do **not** share identity: each has its **own seat key**, its **own wake routine** (webhook), and its **own seat label**.
3. **One writer per file.** For every shared file the manifest names the single writer (parent or child). Two writers on one file is a FIX.
4. **Same compact cycle.** Both run the `station` skill on every wake (owner, peer, routine, self; `--from owner|peer|routine|self`), use **one house TRACKS path** (`ops/cloud-memory/TRACKS.md` in the house suit named by the manifest), and run `survive-compact` after a summary or long-chat wake. After a compact, `Full: due` is written/cleared by the seat itself when no compact hook fires.
5. **Handoffs** between parent and child carry a header of **at most 10 lines**, or go back unread:
   ```
   Scope: <what moves / what is asked>
   Ref: <repo#n, card id, bundle sha256>
   Cause: <why now>
   Gates: <what must pass: verify, Critic Phase 5, inspect ok:true>
   Rerun: <tests/checks to rerun>
   Next owner: <@seat>
   ```

## Teleport v5

Choose one of two modes in the scope manifest or with `--mode`:

- `--mode new-seat --seat <child> --parent-seat <parent>`: create a distinct child seat with its own key.
- `--mode takeover --seat <parent> --parent-seat <parent>`: succeed the existing seat, following `CUTOVER.md`.

Pack writes `.teleport-receipt.json` with `schema`, `head_sha`, `suit_version`, mode, Merkle trees and per-file digests. Send the bundle SHA-256 separately in the KT.
Unpack requires `--sha256`, validates that receipt and every file digest, and reruns the receiver's local `check:merkle --strict` before writing to the destination. Bundled Discipline PASS receipts are never trusted. Legacy bundles without a v5 receipt must be repacked.
Only `--allow-secret <path>` supplied on the current command line allows a reviewed secret-scan finding.
The child's `<seat>.key` must contain exactly 64 bytes and no trailing newline. Verify it with `teleport-verify.sh --seat <seat> --key-sha256 <expected hash>` and at boot with `node house/exo/suit-gate.mjs boot --seat <seat>`.

## 4. Phases

### Phase 0 — Inventory (parent)
1. Read the latest OP-PROC on `origin/main` of the 0xRay repo (read-only; never touch a wake worktree).
2. List routines (`ListRoutines`, enabled vs paused), skills, ops files, board cards, open PRs, standing owner rules.
3. Fill `SCOPE-MANIFEST.template.md`: MOVE / STAY for each item, one writer per shared file, watcher list with cursors.
4. Open or confirm a board card for the port (every packet has a card).

### Phase 1 — Pack (parent)
```bash
cd /workspace/teleport/scripts
./teleport-pack.sh --root /workspace --manifest /workspace/<child>-scope-manifest.md --out /workspace/<child>-teleport-bundle.tar.gz
./teleport-verify.sh /workspace/<child>-teleport-bundle.tar.gz
```
Pack prints `EXCLUDED <reason> <path>` for every forbidden path it left out, fails (exit 5) on secret-looking content, and prints `SHA256` and `SIZE`. Record both. Keep the bundle `chmod 600`.

**Scan rules (pack and verify use the same ones):**
- Forbidden paths are matched case-insensitively and include backups: `SEAT.PEM`, `.ENV`, `SEAT_KEYS/`, `critic.key.bak`, `app.pem.bak`, `*.key.*`, `*.pem.*`, `.env.*` (except `.env.example`/`.sample`/`.template`).
- Content scan flags PEM blocks and known token formats. It also flags a name whose last name-part is `KEY`, `SECRET` or `TOKEN`, assigned a value of 40+ base64 chars, and a name whose last name-part is `KEY`, assigned a 32+ hex value. The name-part is matched case-insensitively in the spellings `KEY`, `Key` or `key` (and the same for SECRET/TOKEN). It counts as a whole name-part when it is preceded by the start of the name or by a non-alphanumeric character (`_`, `-`, `.`), or, when written `Key`/`KEY`, by a lowercase letter (a camelCase transition, as in `authToken`, `refreshToken`, `apiKey`, `clientSecret`, `githubAppPrivateKey`, `x-api-key`); and it must be followed by the end of the name, an optional quote, and `=` or `:`. Plain words that merely end in those letters (`monkey`, `donkey`, `turkey`, `turnkey`) and names where the part continues (`token_count`, `keyboard`, `tokenizer`) are not flagged. Examples flagged: `CRITIC_GITHUB_APP_PRIVATE_KEY=<base64>`, `authToken=`, `refreshToken=`, `accessToken:`, `apiKey=`, `clientSecret=`, `privateKey=`. It also flags 64-hex values in `SEAT_KEYS` JSON and bare 64-hex lines.
- sha256 hashes in docs and receipts do **not** trip the hex rules when the same line labels them (`sha256`, `sha-256`, `shasum`) or when they are in shasum/sha256sum output form (`<64hex>  <filename>`). A bare 64-hex line with no label is treated as a seat key.
- `--allow-secret <path>` (reviewed false positives only) is accepted by pack, verify and unpack. Pack also writes the allowed paths to `.teleport-allow-secret` at the bundle root as an **informational receipt**. **Verify and unpack do not trust that file**: a flagged secret is a FAIL unless its path was passed with `--allow-secret` on the verify or unpack command line. They print the in-bundle list as `INFO bundle receipt ...` so the reviewer can see what pack claimed.
- Symlinks that escape the tree, are absolute, dangle, or point at an excluded path are dropped and listed.
- The scripts need `python3` and run on bash 3.2+ with GNU tar or bsdtar.
 Stay under the 100 MiB copy cap.
Write the KT from `KT.template.md` and the child getting-started skill from `getting-started/SKILL.template.md`. Scan them too:
```bash
mkdir -p /tmp/ktcheck && cp /workspace/<child>-handover-kt.md /tmp/ktcheck/ && bash -c '. ./teleport-lib.sh; teleport_scan_dir /tmp/ktcheck && echo KT-SCAN-CLEAN'
```

### Phase 2 — Transport
1. Copy the bundle, KT and this runbook to Blaze's Mac `/Users/blaze/` (CopyFromBox, machineId of the MacBook Pro).
2. On the Mac: `shasum -a 256 /Users/blaze/<child>-teleport-bundle.tar.gz` must equal the box sha256 byte for byte.
3. If parent and child are on the **same box** (same compute), transport is just the shared path; still record the sha256 so the audit can prove what was ingested.
4. Blaze imports the child template and pastes the KT to the child on turn 1.

### Phase 3 — Unpack and ingest (child)
```bash
cd /workspace/teleport/scripts
./teleport-unpack.sh /workspace/<child>-teleport-bundle.tar.gz --dest /workspace/<child>-teleport-unpack --sha256 <expected sha256 from KT>
```
1. Follow the KT **unpack map** (bundle path -> destination). Run `npm install --ignore-scripts` where `package.json` exists.
2. Write the child's `env.sh` with names only (`LIVE_URL`, `SEAT_KEYS_DIR`, `XRAY_MAIN`, plus `LIVE_INBOX`/`live-inbox` alias lines if missing).
3. Generate the child's **own** seat key and report only its hash:
   ```bash
   (umask 077; mkdir -p /home/box/seat-keys/<child> && set -C && openssl rand -hex 32 | tr -d '\n' > /home/box/seat-keys/<child>/<child>.key)
   chmod 600 /home/box/seat-keys/<child>/<child>.key
   ./teleport-verify.sh --key-file /home/box/seat-keys/<child>/<child>.key
   ```
4. Set the seat label (`seat-label`): `You are <child>, <role slice> on the <plane> plane. Run the station skill first (suit <suit path>).`, plus the `BOOT:` description hook.
5. Save KT facts to durable memory (no secrets). Run `npx @0xray/foundry inspect --skip-live` in the folder that holds `foundry.json` and expect `ok: true`. A shared machine plugin that only fails `machinePlugin` is noted, not "fixed" by editing shared files.
6. Create the child's webhook wake routine; report its URL (not its secret). Blaze pastes the secret into the vault.
7. **Gap check.** Compare the manifest MOVE list with what landed. For each missing item decide:
   - **Never existed as a file** (drafts never saved, media never built, an empty source file): record "not a transport miss", with the source evidence.
   - **Real transport miss** (existed at the source, absent at the child): re-send **only** that item, repack, re-verify, new sha256.
   - **Box-only dependency** (scratch script, hand config): check it in or add it to the bundle before PASS.

### Phase 4 — Cutover
Follow `CUTOVER.md`. Summary: dual-key `SEAT_KEYS.<seat>` = [child primary, parent secondary]; then `SEAT_WEBHOOKS.<seat>` = {url: child routine webhook, key_env: <SEAT>_WAKE_KEY} from a vault secret; watchers follow the overlap rule; pause the parent's moved routines last.

### Phase 5 — Critic Strict audit
Follow `AUDIT-PHASE5.md` and `CRITIC-STRICT.md`. Critic gives PASS or FAIL, never holds silently. Cutover of routines happens only after Phase 5 PASS.

## 5. Cutover checklist
- [ ] Scope manifest complete; every routine/card on exactly one side; one writer per shared file
- [ ] Bundle built by `teleport-pack.sh`; `teleport-verify.sh` PASS; sha256 + size recorded
- [ ] Bundle + KT on Blaze's Mac; Mac `shasum -a 256` equals box sha256
- [ ] KT complete, zero secrets; getting-started skill clean
- [ ] Child unpacked with `--sha256`; gap check done; only real misses re-sent
- [ ] Child made its own key; only sha256 reported
- [ ] Critic Phase 5 PASS
- [ ] `SEAT_KEYS.<seat>` = [child, parent]; deploy SUCCESS; healthz ok
- [ ] Child webhook secret in vault (SET, by name only)
- [ ] `SEAT_WEBHOOKS.<seat>` points at child routine with the right `key_env`
- [ ] Child confirms each moved watcher enabled from the handed-off cursor
- [ ] Parent pauses only the routines that moved; parent keeps STAY routines
- [ ] Both seats run station every wake, one TRACKS path, survive-compact after summaries
- [ ] Bundle cleaned up from box and Mac after verification (KT stays)

## 6. Rollback
1. **Before cutover:** nothing live changed. Delete the child bundle copies; the parent keeps working.
2. **After `SEAT_KEYS` flip:** set `SEAT_KEYS.<seat>` back to [parent] (or [parent, child] while debugging). The parent key was never removed, so this is zero-loss.
3. **After `SEAT_WEBHOOKS` flip:** point `SEAT_WEBHOOKS.<seat>` back to the parent routine URL and key_env; re-enable the parent routine; pause the child routine. Never leave both enabled.
4. **Watcher rollback:** re-enable the parent watcher from the last cursor the child wrote; confirm the child watcher is paused first.
5. **Files:** restore shared files from the pre-unpack snapshot (`tar -czf /workspace/<child>-pre-unpack-snapshot.tar.gz <paths>` taken before `teleport-unpack.sh --force`).
6. Record the rollback on the board card with the handoff header.

Onboarding packets for the child seat (fresh fleet, new seat by role, partial self-port) are indexed in `ONBOARDING.md`.

## 7. Files in this kit
See `README.md` and `ONBOARDING.md`.
