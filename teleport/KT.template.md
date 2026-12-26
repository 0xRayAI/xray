# <Child> Private Handover KT — Teleport from <parent>

> PRIVATE WAKE-AWARENESS PAYLOAD — ZERO SECRETS. No keys, tokens, PEMs or webhook secrets. The child makes its own seat key and reports only its sha256. Blaze generates any GitHub App PEM.

Written <YYYY-MM-DD HH:MM CT> by <parent> from `teleport/TELEPORT.md`.

## 1. Identity, role slice, owner
- Child seat: <child> · role slice: <slice> · plane: <plane>
- Parent seat: <parent> (keeps the STAY slices; secondary for moved slices)
- Owner: <name>, GitHub <handle>, timezone CT. Report times in CT.
- Seat label: `You are <child>, <slice> on the <plane> plane. Run the station skill first (suit <suit path>).`
- Description hook: `BOOT: on any owner message, after a summary, or on a wake, run the station skill first (suit <path>, seat <child>).`

## 2. Scope (from the manifest)
- MOVE: <list of slices/routines/skills/ops/cards>
- STAY with parent: <list>
- Single-writer table for shared files: <table>

## 3. Standing rules
- OP-PROC version and rules to save in behavior memory: <list with issue refs>
- Owner rules for this slice: <list>

## 4. Inventory (as of <time CT>)
- Open PRs / cards / workstreams: <list>
- Routines (enabled vs paused) and which move: <list>
- Cursors to start from: <file = value>

## 5. Bundle and unpack map
- Bundle: `/workspace/<child>-teleport-bundle.tar.gz`; Mac copy `/Users/blaze/<child>-teleport-bundle.tar.gz`
- Size: <bytes> · sha256: <hex>
- Unpack: `teleport-unpack.sh <bundle> --dest /workspace/<child>-teleport-unpack --sha256 <hex>`
| Bundle path | Destination |
|---|---|
| <path> | <path> |

## 6. Box layout and fresh child key
- env.sh `/home/box/seat-config/<child>/env.sh`: `LIVE_URL=<board url>`, `SEAT_KEYS_DIR=/home/box/seat-keys/<child>`, `XRAY_MAIN=<repo with foundry.json>`
- Fresh key: `(umask 077; set -C; openssl rand -hex 32 | tr -d '\n' > /home/box/seat-keys/<child>/<child>.key) && chmod 600 ...; exactly 64 bytes, no trailing newline`; report **only** `sha256sum` hex.
- Secrets by name and load path only: <NAME> via vault env secret.

## 7. Same compute and same compact cycle
- Shared box: <yes/no>; shared suit paths: <paths>
- Station on every wake (`--from owner|peer|routine|self`); one house TRACKS path: <path>
- `survive-compact` after every summary; write/clear `Full: due` yourself when no compact hook fires
- Handoffs to/from parent carry the ≤10-line header: Scope, Ref, Cause, Gates, Rerun, Next owner

## 8. Cutover (see CUTOVER.md)
- Railway `SEAT_KEYS.<seat>` = ["<child sha256>", "<parent sha256>"]
- `SEAT_WEBHOOKS.<seat>` = {url: <child routine webhook URL>, key_env: <SEAT>_WAKE_KEY}
- Watchers: parent keeps each moved watcher on until the child confirms its copy is enabled from the handed-off cursor. Two seats never run the same wake routine at once.
- Parent routines to pause after confirmation: <list>

## 9. Boot checklist (child)
1. Save KT facts to durable memory (no secrets).
2. Set seat label and BOOT hook.
3. Make own key; report sha256 only.
4. `npx @0xray/foundry inspect --skip-live` in the `foundry.json` folder -> `ok: true`.
5. Gap check against the manifest; report never-existed vs real misses.
6. Tell Critic the port is ready for Phase 5.
