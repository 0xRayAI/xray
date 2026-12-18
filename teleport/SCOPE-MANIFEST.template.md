# Teleport scope manifest — <parent> -> <child>

Partial self-port: this file names exactly what moves to the child and what stays with the parent.
Rules: every routine, skill, ops file and board card appears **once**, under MOVE or STAY. Each shared file names **one writer**. Lines that start with `MOVE ` are read by `teleport-pack.sh` (path relative to `--root`, optional `-> <path in bundle>`). `STAY` lines are never packed.

- Parent seat: <parent> · Child seat: <child> · Fleet/account: <fleet>
- Shared box: <yes/no> · Shared suit path: /workspace/<parent>-suit
- House TRACKS path (one for both): /workspace/<house-suit>/ops/cloud-memory/TRACKS.md
- Board card for this port: <repo#n or card id>
- **Seat-name decision (required):** <takeover | new-seat>
  - `takeover`: the child takes over the parent board seat name. At cutover, `SEAT_KEYS.<parent>` = [child primary sha256, parent secondary sha256].
  - `new-seat`: the child gets its own board seat name `<child>`. At cutover, add `SEAT_KEYS.<child>` = [child sha256] (plus a secondary if wanted); the parent `SEAT_KEYS.<parent>` entry stays as is.
  - Chosen: <takeover | new-seat> · Child board seat name: <name> · Reason: <why>
- Written: <YYYY-MM-DD HH:MM CT> by <parent>

## 1. Role slices
| Slice | MOVE / STAY | Notes |
|---|---|---|
| <e.g. inbox triage> | MOVE | |
| <e.g. merges> | STAY | |

## 2. Files and directories to pack (MOVE)
- MOVE <parent>-suit/ops/<file>
- MOVE <parent>-suit/.xray/state/STATION.md -> <child>-suit/.xray/state/STATION.md
- MOVE opproc-ingest
- MOVE <child>-scope-manifest.md

## 3. Files that stay with the parent (STAY)
- STAY <parent>-suit/ops/<file>
- STAY <parent> seat key, PEM and env files (never packed; secrets by name only)

## 4. Routines
| Routine | Enabled now | MOVE / STAY | Watcher? | Cursor file + value to hand off |
|---|---|---|---|---|
| <parent-bifrost-inbox-wake> | yes | MOVE | wake | n/a |
| <mentions-digest> | yes | MOVE | always-on watcher | ops/MENTIONS-CURSOR.md = <id> |
| <other> | paused | STAY | no | |

## 5. Skills
| Skill | MOVE (child needs) / STAY / SHARED library |
|---|---|
| station, survive-compact, seat-label | SHARED (both run them) |
| <skill> | MOVE |

## 6. Board cards and open work
| Card / PR | MOVE / STAY | Next owner after port |
|---|---|---|
| <repo#n> | MOVE | <child> |

## 7. Shared files and single writer
| Path | Writer (parent / child) | Reader |
|---|---|---|
| ops/cloud-memory/TRACKS.md | <parent> | both |
| <file> | <child> | both |

## 8. Identity (never shared)
| | Parent | Child |
|---|---|---|
| Seat key path | /home/box/seat-keys/<parent>/<parent>.key | /home/box/seat-keys/<child>/<child>.key (fresh; report sha256 only) |
| Wake routine | <name> | <name> |
| Seat label | <label> | You are <child>, <slice> on the <plane> plane. Run the station skill first (suit <path>). |

## 9. Secrets the child needs (names and load path only)
| Name | Load path | Who provides |
|---|---|---|
| <CHILD>_WAKE_KEY | vault env secret -> Railway `SEAT_WEBHOOKS` key_env | Blaze pastes into vault |
| <GITHUB_APP_PRIVATE_KEY name> | vault env secret | Blaze generates PEM |
