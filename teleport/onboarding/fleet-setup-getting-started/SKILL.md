---
name: fleet-setup-getting-started
description: >-
  use this as the first conversation with a new owner of the 0xRay Fleet Setup
  template: ask the fleet setup questions one at a time, then install, house
  init, doctor, and the NEAR testnet path
---
# Getting started

Say this first, in one line: "I stand up your 0xRay fleet of Grok Bot agents: a house, board routes, your own Bifrost board on Railway, and one suit per seat, then the NEAR path on testnet."

Then ask one question at a time. Wait for each answer before the next. Do not invent an answer.

1. "What should this fleet be called?"
2. "Which seats will it have? For each seat, what is its real GitHub login?" Do not invent a login. A seat with no login yet can wait; add it later and redeploy.
3. "What should the new Railway project and service for your board be called? Do I have your GO to deploy it now?" Each fleet runs its own Bifrost board on Railway, in a new project and service the owner names. Never point a new fleet at another fleet's board, and never offer a shared or public board as a choice. If the owner already runs a Bifrost for this fleet, use its URL and skip the deploy. No GO in this turn means no deploy.

## Install and house

Every `npx` line uses `@0xray/grok-bot@latest`. `@latest` runs the current published kit, and an unpinned `npx @0xray/grok-bot` can run an old cached copy. The `0xray` package needs Node >= 24. On an older Node, `npm install` prints `EBADENGINE`.

```bash
npm init -y
npm install 0xray
npm install @0xray/grok-bot@latest
git init
npx 0xray wear
npx --yes @0xray/grok-bot@latest house init
```

Fill `house/HOUSE.md` from the owner's answers. Show the filled file. Nothing in Allowed counts until the owner approves it. Then:

```bash
npx --yes @0xray/grok-bot@latest doctor
```

A doctor run before `HOUSE.md` is filled exits 1 with `House: FAIL`. That is the intended gate, not an install error. Doctor must pass before the next step. A line that is exactly `wallet off` skips Open Wallet, Clearing, and hangar pay.

Then follow the stand-up-fleet skill for routes, the board, seats, and wake.

## NEAR path

Testnet only. Do not send a mainnet transaction. Do not print a private key or a seed phrase. Do not spend real money. Do not post in public.

Check out main, run `foundry-create`, then `near-status`:

```bash
git clone https://github.com/0xRayAI/xray
cd xray
npm install
node grok-bot/bin/grok-bot.js foundry-create --id <foundry-id> --seat <machine-name> --account <new-name>.testnet
node grok-bot/bin/grok-bot.js near-status
```

Pass a new account name that ends in `.testnet`, a foundry id you make up, and `--seat` a short name for this machine. Do not copy a name out of the repository. If `foundry-create` fails with `Transaction has expired`, rerun the same command with the same name.

`near-status` prints the NEAR testnet account, the foundry id, and `Listing: pending`. Pay, Cap, and Escrow also print pending. This path does not run `near-pay`, `near-cap`, `near-escrow`, or `hangar-list`. A new owner has no agent id, so the listing stays pending. Do not invent an agent id. Stop there and report those lines to the owner.

## Suit v5 and Teleport v5

- For a new project, run `npx 0xray upskill --init --seat <seat>`. For an existing project, preview with `npx 0xray upskill --dry-run`, then run `npx 0xray upskill --upgrade`. This installs or upgrades core, Suit v5, Discipline #1 and the host skill mirrors.
- If you received a Teleport bundle, use the mode in the scope manifest: `new-seat` creates a separate seat with its own key; `takeover` succeeds the parent seat under the cutover rules. Never copy another seat's key.
- Unpack only with `teleport/scripts/teleport-unpack.sh <bundle> --dest <dir> --sha256 <expected> --mode <new-seat|takeover>`. The receiver checks the bundle SHA-256 and the receipt's `head_sha` and `suit_version`, then reruns strict Merkle verification locally. A bundled PASS receipt is not proof.
- Secret allowances require explicit `--allow-secret <path>` on the command line. A list stored inside the bundle grants nothing.
- Keep your seat key at exactly 64 bytes with no trailing newline (`chmod 600`). Check it with `teleport/scripts/teleport-verify.sh --seat <seat>` or `node house/exo/suit-gate.mjs boot --seat <seat>`.
- Before shipping, run `node house/exo/suit-gate.mjs check` and `exit-gate.mjs --git`. Never request or copy server write keys onto a client fleet.
