# Teleport cutover (Phase 4)

Cutover uses **dual keys**, never copied `.key` files. Forge (with Critic) does the flips. Blaze does only the human steps: import the template, paste the KT, generate PEMs, paste webhook secrets into the vault.

Entry condition: Critic Phase 5 PASS (`AUDIT-PHASE5.md`), gap check closed, child has reported its own key sha256.

In a **partial self-port**, "seat" below is the board seat name whose moved slices the child now serves. If the child gets its **own** board seat name, add a new `SEAT_KEYS.<child>` entry instead of rewriting the parent's; the parent's entry stays as is. Which one applies is the **Seat-name decision** field (`takeover` or `new-seat`) in the scope manifest (`SCOPE-MANIFEST.template.md`). Read it before step 1; if it is blank, stop and ask the parent to fill it.

## Order

1. **Keys — `SEAT_KEYS` (Railway `burst-live`, service env).**
   - Read the current `SEAT_KEYS` JSON and note the existing parent hash (do not print keys; hashes only).
   - Set `SEAT_KEYS.<seat>` = `["<child primary sha256>", "<parent secondary sha256>"]`.
   - Wait for deploy SUCCESS; `GET /healthz` returns ok.
   - Child proves it: `live-inbox <seat> --turn start --from owner --note "teleport child online"` (or `--peek`) succeeds.
2. **Webhook secret into the vault (Blaze).** Blaze saves the child routine's webhook secret through the vault env_secret form under the name `<SEAT>_WAKE_KEY` (or `<SEAT>_NEW_WAKE_KEY` while both exist). Confirm it is SET by name only. Never paste it in chat.
3. **Webhook — `SEAT_WEBHOOKS`.**
   - Check the exact `key_env` the seat uses before changing anything.
   - Set `SEAT_WEBHOOKS.<seat>` = `{"url": "<child routine webhook URL>", "key_env": "<SEAT>_WAKE_KEY"}`.
   - Wait for deploy SUCCESS and healthz ok. Send one test wake and confirm the **child** ran it and the parent did not.
4. **Watchers — overlap rule.** Any always-on watcher (for example a mentions digest) **stays on at the parent** until the **child confirms** its own copy is enabled and started from the handed-off cursor (e.g. `MENTIONS-CURSOR.md = <id>`). Only then does the parent pause its copy. Both watcher copies running for a short overlap is allowed only if they are read-only digests; they must never both post. Two seats never run the same **wake** routine at the same time.
5. **Pause the parent's moved routines.** Parent pauses only the routines the manifest marks MOVE. STAY routines keep running on the parent. Record each pause on the board card.
6. **Cycle alignment check.** Both seats: station on every wake, same house TRACKS path, `survive-compact` after summaries. Child seat label set.
7. **Cleanup.** After verification, delete bundle copies from the box and Blaze's Mac. Keep the KT and manifest (checked in or on the card).

## Checklist
- [ ] Phase 5 PASS recorded
- [ ] `SEAT_KEYS.<seat>` = [child, parent]; deploy SUCCESS; healthz ok; child board call works
- [ ] `<SEAT>_WAKE_KEY` SET in vault (name only)
- [ ] `key_env` verified; `SEAT_WEBHOOKS.<seat>` -> child URL; test wake hits child only
- [ ] Each moved watcher: child confirmed enabled from cursor -> parent paused
- [ ] Parent paused moved routines only
- [ ] Station / TRACKS / survive-compact aligned
- [ ] Board card updated with handoff header

## Rollback
See `TELEPORT.md` section 6. Short form: restore `SEAT_KEYS.<seat>` to the parent hash, point `SEAT_WEBHOOKS.<seat>` back to the parent routine, re-enable the parent routines, pause the child routine, and never leave both wake routines enabled.
