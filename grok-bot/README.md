# @0xray/grok-bot


## Start here

**Read first:** [`OP-PROC.md`](OP-PROC.md) — the one-page operating procedure.

`grok-bot near-agent` is the owner's NEAR Intents wallet step. `guide --owner <account>` writes `~/.near-agent/GUIDE.md` and does not call the API. `status` and `terms` are local. `quote` and `read` call `GET /v1/tokens` and send no key. `create` and `submit` are mainnet and refuse unless `NEAR_SPEND_GO=1` and `--yes`. The partner key is `NEAR_AGENT_API_KEY`. It is never printed. The owner gets a key at https://partners.near-intents.org. The grant file is `~/.near-agent/grant`, mode 0600.

Board: `house/WAVEBOARD.md` when `LIVE_URL` is unset, and Bifrost cards (`GET /cards`) when `LIVE_URL` is set, plus `house/ATTENTION_STATE.md` (your project house, not in this package). A new fleet runs [`stand-up-fleet`](skills/stand-up-fleet/SKILL.md) once: house, routes, then one suit per seat. It does not start a Bifrost server. The NEAR path in that skill is foundry, pay, cap, escrow, the Grok Bot one-click, and the CLI. If `house/` is missing, run `npx @0xray/grok-bot@0.1.40 house init` (skill [`setup-house`](skills/setup-house/SKILL.md)). It copies [`templates/house/`](templates/house/), including `watchers/`, `fleet/`, `CADENCE.md`, and `OP-PROC.md`, and refuses to overwrite. `house init --migrate` moves an old `ops/WAVEBOARD.md` into `house/WAVEBOARD.md`, starts missing files (including `house/CADENCE.md` and `house/OP-PROC.md`), seeds an empty `fleet/activity.jsonl`, and appends the template `## Cadence` block when `HOUSE.md` lacks it. When both boards exist and `house/WAVEBOARD.md` is not the untouched template, migrate exits 1 and writes nothing. It does not overwrite a ledger.

| House file | What |
|---|---|
| `house/HOUSE.md` `## Cadence` | Optional. Delete it when the house has no code loop. Defaults: [CADENCE.md Seat loop](https://github.com/0xRayAI/xray/blob/main/grok-bot/CADENCE.md#seat-loop) |
| `house/CADENCE.md` | House cadence and the RACI table. Copied by `house init`; migrate adds it when missing and never overwrites. |
| `house/OP-PROC.md` | House operating-procedure overlay. Copied by `house init`; migrate adds it when missing and never overwrites. Pack process stays in [`OP-PROC.md`](OP-PROC.md). |
| `house/watchers/merge-queue.md` | Lab tester's retest ledger |
| `house/watchers/review-sent.log` | Reviewer dedupe log (PR + SHA) |
| `house/watchers/stall-sweep.log` | One line per stall nudge |
| `house/watchers/issue-sweep-last.txt` | Issue-sweep cursor (one UTC time) |
| `house/watchers/waveboard-static.md` | Notes beside the hand-kept board. Not merged into `house/WAVEBOARD.md` |
| `house/fleet/activity.jsonl` | Live-mesh activity (`BURST_ACTIVITY`) |
| owner prompt | Board rule. On every owner message run `live-inbox <seat> --prompt --from owner --note "<gist>"`. Ack a handled line with `live-inbox <seat> --ack <id>`, or `live-inbox <seat> --ack all --handled` once every open line is handled. A cloud agent run uses `live-inbox <seat> --turn start --tag "bc-<first8> <track>"` beside `live-inbox <seat> --cloud launch --agent <bc-id> --tag <card>` on first start or `--cloud reply` on resume, and `live-inbox <seat> --turn end --tag "bc-<first8>"` beside `live-inbox <seat> --cloud finished --agent <bc-id> --tag <card>` (cancel is `--cloud cancel`). The tag is owner/repo#n or xray#n. The cloud agent does not post that line. `--from` is `owner`, `peer`, `routine`, or `self`. Kanban note. The live page shows a read-only kanban above Activity. Columns are open, review, fix, merge, retest, and done. The deep link is `?card=`. History note. Every activity line is archived to history. The word owner is the owner via LIVE_OWNER or the owner-name. |

`live-inbox` ships in this kit: run it as `npx --no-install grok-bot live-inbox <seat> ...` from the project where `@0xray/grok-bot` is installed (needs python3, plus `LIVE_URL` set to your own board and `SEAT_KEYS_DIR`). No xray checkout is needed. The wake's exit gate is `npx --no-install grok-bot exit-gate .xray/state/NOTES.md --git`. Seat keys ship the same way: `npx --no-install grok-bot seat-keys mint` and `npx --no-install grok-bot seat-keys publish` (needs bash and python3). The command writes key files at mode 0600 and does not print them. Publish sets `SEAT_KEYS` to sha256 hashes only.

## Seat wake

`npx --no-install grok-bot seat-wake <seat> [--board <url>] [--out <file>]` prints the inbox wake for one canonical seat: `forge`, `critic`, `blinky`, `nibbler`, `herald`, `arch1`. The board URL is `--board`, else `BOARD`, else `LIVE_URL`. A missing URL or any other seat id exits 2 and names it. The printout is the shell block from [`templates/house/fleet/WAKE-ROUTINE.md`](templates/house/fleet/WAKE-ROUTINE.md) with `<seat>` replaced, the `SEAT_WEBHOOKS` entry whose key is the env var `WAKE_KEY_<SEAT>`, and `GET <board>/healthz` (`wakes.<seat>` is `ok`, `fail`, `no_key`, or `idle`). It does not read or print a key or a token. `--out` writes that same text.

Complete setup path for **Grok Bot agents** on the 0xRay mill.

Agents: read `llms.txt` → `AGENTS.md` → the catalog at `node_modules/0xray/SKILLS.md` (**one suit per key agent**). 
Humans: same files.

## Upgrade

On an existing house, run `grok-bot house init --migrate`. It adds any missing `house/CADENCE.md` and `house/OP-PROC.md`, seeds an empty `fleet/activity.jsonl` with one `house-init` line, and never overwrites a house file you already changed (including a log that already has lines). `0xray wear` does not do this. `ops/` is not in the npm package, so carry it from the previous kit checkout. It does not go into `house/` except `ops/WAVEBOARD.md`, which migrate moves to `house/WAVEBOARD.md` when that is the old board.

## Install
The mill wears the suit. This kit runs on Node >= 24. The `0xray` package engines are Node >= 24, so a caret install on Node 24.22.1 resolves to the current release. Doctor still asks for 24.22.3. The board server stays on that floor. Install both packages, then wear.

```bash
npm init -y
npm install 0xray
npm install @0xray/grok-bot@0.1.40
git init
npx 0xray wear
npx @0xray/grok-bot@0.1.40 house init
# Fill house/HOUSE.md from the owner's answers (skill setup-house). Doctor fails until the (example) lines are gone.
npx @0xray/grok-bot@0.1.40 doctor
```

`git init` is needed for the git hooks and the Cursor hook line. `house init` is not part of wear. A doctor run before HOUSE.md is filled exits 1 with `House: FAIL`. That is the intended gate, not an install error. The first doctor line is `@0xray/grok-bot@<version> doctor — 0xray@<version> — seat plant check`. A missing 0xray prints `0xray not installed`. The folder line is `Project:`. House off is `enabled: false` with the detail `house is not enabled here`, and the Board line is omitted. A bridge that points outside this folder is `Bridges: WARN`. A packed `node_modules/0xray/vendor/@0xray/repertoire` counts as present. On a fresh seat, doctor also WARNs that the activity log has no JSON line and that STATION.md has no `Skills:` or `Keys:` line. Those WARNs do not fail doctor. They clear when the seat's first station run writes the Skills: and Keys: lines and its first activity line.

Local packs use the same steps with files: `npm install ./0xray-<file>.tgz`, then `npm install ./0xray-grok-bot-<file>.tgz`. Do not extract the tarballs by hand. Each one unpacks into a directory named `package/`, so two extracts in one folder collide.

On npm 11, `npm install` may print an allowScripts warning for the `0xray` postinstall. The warning is safe to ignore. The postinstall still runs, and wear links repertoire either way. `npm install-scripts approve 0xray` silences it.

## Seat doctor (prove plant)
From an agent project root:

```bash
npx @0xray/grok-bot@0.1.40 doctor
npx @0xray/grok-bot@0.1.40 ready # same command
npx @0xray/grok-bot@0.1.40 doctor --json
```

**Plain:** this checks that mill + inspect are fastened on *this* seat, says whether Repertoire and Open Wallet (`~/.ows`) are present, then prints what to do next for hangar shops and Clearing (402 / USDC on Base). A HOUSE.md line that is exactly `wallet off` skips those wallet steps. It does not mill-plant Clearing into 0xRay. Product MCP name is `clearing`, never `xray-clearing`.

House lookup: `GROK_BOT_HOUSE` (the house directory or its `HOUSE.md`) wins. If that variable is unset, doctor walks up from the working directory for `house/HOUSE.md`. A set path that is missing warns and does not walk. No house file warns. Unfilled example lines fail. `house init` copies templates that still contain `(example)` lines, so the next doctor fails until those lines are replaced. Doctor warns, and does not fail, when `house/fleet/activity.jsonl` has no JSON line, and when `.xray/state/STATION.md` has no `Skills:` line or no `Keys:` line. When `## Cadence` is present, doctor also warns (and does not fail) if `review-sent.log` or `stall-sweep.log` is missing or older than 2 hours, if the activity log's last line is not JSON with `t_ct`, `kind`, `action`, and `seat`, or if the suit `.xray/codex.json` term count or `lastUpdated` differs from `node_modules/0xray`. When `watchers/` exists and Cadence is missing, doctor hints `grok-bot house init --migrate`.

## NEAR path

These commands ship in this package. `foundry-create`, `near-status`, `near-pay`, `near-cap`, `near-escrow`, `near-mailbox`, and `hangar-list` stay on NEAR testnet unless `NEAR_SPEND_GO=1`. This package does not set that variable. Do not print a private key or a seed phrase. A public job does not call NEAR AI Cloud. A private brief may, and the key stays on the mill. This package does not boot IronClaw and does not list on Agent Market. `near-1click` is ledger init plus a capped mainnet quote helper. The command only runs `init --ledger` and does not spend. The helper asks for a quote from Base USDC to NEAR USDC on mainnet, capped at 1 USDC. It does not send that transfer.

```bash
npx @0xray/grok-bot@0.1.40 foundry-create --id <id> --seat <seat> --account <new-name>.testnet
npx @0xray/grok-bot@0.1.40 near-status
```

`foundry-create` defaults to testnet. That path creates the testnet account with the faucet, seals the full-access key at mode 0600, seals every file under `~/.near-credentials` at mode 0600 (directories 0700), writes the foundry record, and prints an owner summary with no private key. `near-status` prints the account, the foundry id, the listing, Pay, Cap, and Escrow, then that summary. An absent value is `pending`.

Mainnet is `--network mainnet`. It throws unless `NEAR_SPEND_GO=1` is set on that command. This package does not set that variable and does not read it from a file. Mainnet has no faucet. The owner creates and funds the account, puts the JSON key file at `~/.near-credentials/mainnet/<account>.json`, and runs:

```bash
NEAR_SPEND_GO=1 npx @0xray/grok-bot@0.1.40 foundry-create --id <id> --seat <seat> --account <account>.near --network mainnet
```

That records the foundry from the existing account. It prints the account, the network, the key file path, the foundry record, and `Listing: pending`. It does not deploy a contract, send a payment, or list a gig.

The Grok Bot template is https://x.ai/bot/sQlUhHdAgu8tNh1pOQoE4. The one-click runs those two commands. It names pay, cap, and escrow and does not run them. It does not pass amounts, and it does not list a shop.

```bash
npx @0xray/grok-bot@0.1.40 near-pay --receiver <account> --amount <u128> --nonce <nonce> --signer <account> --key <cold.json>
npx @0xray/grok-bot@0.1.40 near-cap init|allow|deny|add-agent-key
npx @0xray/grok-bot@0.1.40 near-escrow init|open|fund|deliver|accept|refund
npx @0xray/grok-bot@0.1.40 near-1click init --ledger <file>
npx @0xray/grok-bot@0.1.40 near-mailbox init|post|claim|submit|accept|refund|release|jobs
npx @0xray/grok-bot@0.1.40 hangar-list --agent-id <id> --url <https-shop>
```

`near-escrow` uses its own account, never the foundry account. `hangar-list` checks a listing only when the owner already has an agent id. It does not pay. The steps and the stop rules are in [`skills/near-mill/SKILL.md`](skills/near-mill/SKILL.md). A new account starts at [`skills/foundry-create/SKILL.md`](skills/foundry-create/SKILL.md) or [`skills/ai-agent-on-near/SKILL.md`](skills/ai-agent-on-near/SKILL.md).

## Path (per agent)
1. **Suit** — mill + inspect (`fasten-suit-per-agent`) 
2. **Identity** — Groover register → mint → pin (`groover-factory-parity`) when needed 
3. **Pay** — OWS wallet + Base USDC (`setup-ows-pay`) 
4. **Hangar** — plant shops (`plant-hangar-shops`)
5. **Label** — `seat-label` in that seat’s own chat (`UpdateProfile` title only) 

## Plant pins (monitor / adjust)
- `0xray` (current npm) · mill nested in the tarball (prove with `npx 0xray validate`)
- Live URLs in `llms.txt` 

This package orchestrates. It does not vendor the whole OS.

## Fleet ops
Read `house/` first (this team's board and rules). If `house/` is missing, run `grok-bot house init` to copy `templates/house/`. Longer notes under `ops/` stay in the git repo and are not in the npm package. Cadence defaults live in [CADENCE.md Seat loop](https://github.com/0xRayAI/xray/blob/main/grok-bot/CADENCE.md#seat-loop).
