# @0xray/grok-bot

This is the setup kit for Grok Bot agents that run on 0xRay. It gives a team one folder of rules and a task board, a set of rules for each agent, and a check that the setup is in place.

To start a fleet from the template, open [Agent Fleet](https://x.ai/bot/sQlUhHdAgu8tNh1pOQoE4).

## Install

This kit runs on Node 24 or newer. Doctor still asks for 24.22.3.

```bash
npm init -y
npm install 0xray@latest
npm install @0xray/grok-bot@latest
git init
npx 0xray wear
npx @0xray/grok-bot house init
# Replace the (example) lines in house/HOUSE.md with the owner's answers.
# See skills/setup-house/SKILL.md.
npx @0xray/grok-bot doctor
```

`git init` is required for the git hooks and the Cursor hook line. `house init` is separate from `npx 0xray wear`. It copies [`templates/house/`](templates/house/) into `house/`, including `watchers/`, `fleet/`, `CADENCE.md`, and `OP-PROC.md`, and it refuses to overwrite an existing house.

Doctor exits 1 with `House: FAIL` until the `(example)` lines in `house/HOUSE.md` are replaced. That is the intended check, not a broken install.

To install from local package files, run `npm install ./0xray-<file>.tgz`, then `npm install ./0xray-grok-bot-<file>.tgz`. Do not extract the tarballs by hand. Each one unpacks into a folder named `package/`, so two extracts in one folder collide.

On npm 11, `npm install` may warn about the `0xray` install script. The script still runs, and wear still links repertoire. `npm install-scripts approve 0xray` silences the warning.

## Check the setup

```bash
npx @0xray/grok-bot doctor
npx @0xray/grok-bot doctor --json
```

`ready` is the same command as `doctor`.

Doctor checks that this project has the suit installed. It also says whether Repertoire and the Open Wallet folder `~/.ows` are present, and what to do next for hangar shops and Clearing (USDC payments on Base). A line in `HOUSE.md` that is exactly `wallet off` skips the wallet steps.

If `GROK_BOT_HOUSE` is set, doctor reads that house directory or its `HOUSE.md`. If the variable is unset, doctor walks up from the current folder looking for `house/HOUSE.md`. A set path that does not exist warns and does not walk. No house file warns. Unfilled `(example)` lines fail.

Doctor warns, and does not fail, when `house/fleet/activity.jsonl` has no JSON line, and when `.xray/state/STATION.md` has no `Skills:` line or no `Keys:` line. Those warnings clear after the seat's first station run.

When `## Cadence` is present, doctor also warns, and does not fail, if `review-sent.log` or `stall-sweep.log` is missing or older than 2 hours, if the last activity line is not JSON with `t_ct`, `kind`, `action`, and `seat`, or if the suit's `.xray/codex.json` term count or `lastUpdated` differs from `node_modules/0xray`. When `watchers/` exists and Cadence is missing, doctor suggests `grok-bot house init --migrate`.

## Upgrade an existing house

```bash
npx @0xray/grok-bot house init --migrate
```

Migrate adds any missing `house/CADENCE.md` and `house/OP-PROC.md`, seeds an empty `fleet/activity.jsonl`, and does not overwrite a house file you already changed, including a log that already has lines. It moves an old `ops/WAVEBOARD.md` into `house/WAVEBOARD.md`, starts missing files, and appends the template `## Cadence` block when `HOUSE.md` lacks it. If both boards exist and `house/WAVEBOARD.md` is no longer the untouched template, migrate exits 1 and writes nothing. It does not overwrite a ledger.

`npx 0xray wear` does not do this. `ops/` is in the git repo only, not in the npm package, so carry it from the previous kit checkout. It does not go into `house/`, except `ops/WAVEBOARD.md`, which migrate moves when that file is the old board.

## Start a new fleet

A new fleet runs [`stand-up-fleet`](skills/stand-up-fleet/SKILL.md) once. It creates the house, the routes, and one suit per agent. It does not start a Bifrost server.

The task board is `house/WAVEBOARD.md` when `LIVE_URL` is unset. When `LIVE_URL` is set, the board is Bifrost (`GET /cards`). `house/ATTENTION_STATE.md` sits beside the board, in the project house, and is not in this package.

Read [`OP-PROC.md`](OP-PROC.md) for the operating procedure. A house can add its own overlay in `house/OP-PROC.md`. The pack procedure stays in `OP-PROC.md`.

## House files

| File | What it is |
|---|---|
| `house/HOUSE.md` | Team rules. The optional `## Cadence` section can be deleted when the house has no code loop. Defaults are in [CADENCE.md, Seat loop](https://github.com/0xRayAI/xray/blob/main/grok-bot/CADENCE.md#seat-loop). |
| `house/CADENCE.md` | House cadence and the table of who does what. Copied by `house init`. Migrate adds it when missing and never overwrites it. |
| `house/OP-PROC.md` | House overlay on the pack procedure. Copied by `house init`. Migrate adds it when missing and never overwrites it. |
| `house/watchers/merge-queue.md` | Retest ledger for the lab tester. |
| `house/watchers/review-sent.log` | Reviews already sent, by pull request and commit. |
| `house/watchers/stall-sweep.log` | One line per stall nudge. |
| `house/watchers/issue-sweep-last.txt` | Last issue-sweep time, one UTC time. |
| `house/watchers/waveboard-static.md` | Notes beside the hand-kept board. Not merged into `house/WAVEBOARD.md`. |
| `house/fleet/activity.jsonl` | Activity log for the fleet. |

## Board messages

`live-inbox` ships in this kit. From a project where `@0xray/grok-bot` is installed, run it as `npx --no-install grok-bot live-inbox <seat> ...`. It needs python3. A live board also needs `LIVE_URL` set to your own board, and `SEAT_KEYS_DIR`. No xray checkout is needed.

On every owner message, record it:

```bash
npx --no-install grok-bot live-inbox <seat> --prompt --from owner --note "<gist>"
```

Mark a handled line with `live-inbox <seat> --ack <id>`, or `live-inbox <seat> --ack all --handled` once every open line is handled. `--from` is `owner`, `peer`, `routine`, or `self`.

A cloud agent run records its start and end beside the cloud event:

- Start: `live-inbox <seat> --turn start --tag "bc-<first8> <track>"`, beside `live-inbox <seat> --cloud launch --agent <bc-id> --tag <card>` on first start, or `--cloud reply` on resume.
- End: `live-inbox <seat> --turn end --tag "bc-<first8>"`, beside `live-inbox <seat> --cloud finished --agent <bc-id> --tag <card>`. A cancel uses `--cloud cancel`.

The tag is `owner/repo#n` or `xray#n`. The cloud agent does not post that line.

Board rule. On every owner message run `live-inbox <seat> --prompt --from owner --note "<gist>"`. Ack a handled line with `live-inbox <seat> --ack <id>`, or `live-inbox <seat> --ack all --handled` once every open line is handled. A cloud agent run uses `live-inbox <seat> --turn start --tag "bc-<first8> <track>"` beside `live-inbox <seat> --cloud launch --agent <bc-id> --tag <card>` on first start or `--cloud reply` on resume, and `live-inbox <seat> --turn end --tag "bc-<first8>"` beside `live-inbox <seat> --cloud finished --agent <bc-id> --tag <card>` (cancel is `--cloud cancel`). The tag is owner/repo#n or xray#n. The cloud agent does not post that line. `--from` is `owner`, `peer`, `routine`, or `self`. Kanban note. The live page shows a read-only kanban above Activity. Columns are open, review, fix, merge, retest, and done. The deep link is `?card=`. History note. Every activity line is archived to history. The word owner is the owner via LIVE_OWNER or the owner-name.

The live page shows a read-only board above Activity. Its columns are open, review, fix, merge, retest, and done. The deep link is `?card=`. Every activity line is archived to history.

The wake's exit check is `npx --no-install grok-bot exit-gate .xray/state/NOTES.md --git`.

Seat keys ship the same way:

```bash
npx --no-install grok-bot seat-keys mint
npx --no-install grok-bot seat-keys publish
```

These need bash and python3. Key files are written with mode 0600 and are not printed. Publish stores sha256 hashes only in `SEAT_KEYS`.

## Seat wake

```bash
npx --no-install grok-bot seat-wake <seat> [--board <url>] [--out <file>]
```

This prints the inbox wake for one seat: `forge`, `critic`, `blinky`, `nibbler`, `herald`, or `arch1`. The board URL is `--board`, else `BOARD`, else `LIVE_URL`. A missing URL, or any other seat name, exits 2 and names it.

The printout is the shell block from [`templates/house/fleet/WAKE-ROUTINE.md`](templates/house/fleet/WAKE-ROUTINE.md) with `<seat>` replaced, the `SEAT_WEBHOOKS` entry whose key is the environment variable `WAKE_KEY_<SEAT>`, and `GET <board>/healthz` (`wakes.<seat>` is `ok`, `fail`, `no_key`, or `idle`). It does not read or print a key or a token. `--out` writes that same text to a file.

## NEAR path

These commands ship in this package: `foundry-create`, `near-status`, `near-pay`, `near-cap`, `near-escrow`, `near-mailbox`, and `hangar-list`. They stay on NEAR testnet unless `NEAR_SPEND_GO=1` is set on that command. This package does not set that variable, and does not read it from a file. Do not print a private key or a seed phrase.

New accounts start at [`skills/foundry-create/SKILL.md`](skills/foundry-create/SKILL.md) or [`skills/ai-agent-on-near/SKILL.md`](skills/ai-agent-on-near/SKILL.md). The later steps and the stop rules are in [`skills/near-mill/SKILL.md`](skills/near-mill/SKILL.md).

```bash
npx @0xray/grok-bot foundry-create --id <id> --seat <seat> --account <new-name>.testnet
npx @0xray/grok-bot near-status
```

`foundry-create` defaults to testnet. It creates the testnet account with the faucet, saves the full-access key at mode 0600, saves every file under `~/.near-credentials` at mode 0600 (directories 0700), writes the foundry record, and prints an owner summary with no private key. `near-status` prints the account, the foundry id, the listing, Pay, Cap, and Escrow, then that summary. A missing value prints `pending`.

Mainnet has no faucet. The owner creates and funds the account, puts the JSON key file at `~/.near-credentials/mainnet/<account>.json`, and runs:

```bash
NEAR_SPEND_GO=1 npx @0xray/grok-bot foundry-create --id <id> --seat <seat> --account <account>.near --network mainnet
```

Mainnet throws unless `NEAR_SPEND_GO=1` is set on that command. This records the foundry from the existing account. It prints the account, the network, the key file path, the foundry record, and `Listing: pending`. It does not deploy a contract, send a payment, or list a gig.

The Agent Fleet template is [https://x.ai/bot/sQlUhHdAgu8tNh1pOQoE4](https://x.ai/bot/sQlUhHdAgu8tNh1pOQoE4). Its one-click setup runs `foundry-create` and `near-status` only. It names pay, cap, and escrow and does not run them. It does not pass amounts, and it does not list a shop.

```bash
npx @0xray/grok-bot near-pay --receiver <account> --amount <u128> --nonce <nonce> --signer <account> --key <cold.json>
npx @0xray/grok-bot near-cap init|allow|deny|add-agent-key
npx @0xray/grok-bot near-escrow init|open|fund|deliver|accept|refund
npx @0xray/grok-bot near-1click init --ledger <file>
npx @0xray/grok-bot near-mailbox init|post|claim|submit|accept|refund|release|jobs
npx @0xray/grok-bot hangar-list --agent-id <id> --url <https-shop>
```

`near-escrow` uses its own account, never the foundry account. `hangar-list` checks a listing only when the owner already has an agent id. It does not pay.

`near-1click` is ledger init plus a capped mainnet quote helper. Its quote helper asks for a mainnet quote from Base USDC to NEAR USDC, capped at 1 USDC. The command only runs `init --ledger` and does not spend. It does not send that transfer.

`grok-bot near-agent` is the owner's NEAR Intents wallet step. `guide --owner <account>` writes `~/.near-agent/GUIDE.md` and does not call the API. `status` and `terms` stay local. `quote` and `read` call `GET /v1/tokens` and send no key. `create` and `submit` are mainnet and refuse unless `NEAR_SPEND_GO=1` and `--yes`. The partner key is `NEAR_AGENT_API_KEY`, and it is never printed. The owner gets a key at https://partners.near-intents.org. The grant file is `~/.near-agent/grant`, mode 0600.

A public job does not call NEAR AI Cloud. A private brief may, and the key stays on the machine that runs the kit. This package does not start IronClaw and does not list on Agent Market.

## Later, for each agent

1. **Suit.** Install that agent's rules and checks. Skill [`fasten-suit-per-agent`](skills/fasten-suit-per-agent/SKILL.md).
2. **Identity.** Register the agent when it needs an identity. Skill [`groover-factory-parity`](skills/groover-factory-parity/SKILL.md).
3. **Pay.** Set up the local wallet for USDC on Base. Skill [`setup-ows-pay`](skills/setup-ows-pay/SKILL.md).
4. **Shops.** Set up the paid shop fronts. Skill [`plant-hangar-shops`](skills/plant-hangar-shops/SKILL.md).
5. **Label.** Run `seat-label` in that agent's own chat, and change only the profile title.

This package sets up the agents. It does not include the whole 0xRay system.

Live URLs are listed in [`llms.txt`](llms.txt).

## Read next

- [`OP-PROC.md`](OP-PROC.md), the operating procedure
- [`AGENTS.md`](AGENTS.md)
- [`llms.txt`](llms.txt)
- [`SKILLS.md`](SKILLS.md)
- [`templates/house/`](templates/house/), the files `house init` copies into this team's `house/` folder.
