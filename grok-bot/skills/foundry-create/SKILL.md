---
name: foundry-create
description: >-
  Create the person's foundry on a fresh project: shop config plus the NEAR
  receiver from near-seat. grok-bot doctor prints the foundry id and that
  receiver.
---
# foundry-create

`grok-bot foundry-create --id <id> --seat <seat> --account <account> [--network testnet|mainnet]`

That command creates the foundry on a fresh project. The default network is testnet. It runs near-mill, which runs near-seat, then records the foundry. The same id, receiver, and network keeps the record. A different id, receiver, or network stops unless you pass `--force`.

Testnet creates the account with the faucet. Mainnet has no faucet. `--network mainnet` throws unless `NEAR_SPEND_GO=1` is set on that command. This command does not read that variable from a file, does not write it, and does not export it. On mainnet the owner creates and funds the account, puts the JSON key file at `~/.near-credentials/mainnet/<account>.json`, and reruns the command. The command then records the foundry from that account. It prints the account, the network, the key file path, the foundry record path, and `Listing: pending`. It does not create the account, deploy a contract, send a payment, or list a gig.

The record is `.xray/state/foundry.json`:

- `id` is the foundry id for this project
- `receiver` is the near-seat account
- `network` is `near:testnet` or `near:mainnet`
- `shop.near` is the USDC choice for that network and `shop.base` is the Base mainnet USDC choice. They are stored apart. Testnet USDC is `3e2210e1184b45b64c8a434c0a7e7b23cc04ea7eb7a6c3c32520d03d4afcb8af`. Mainnet USDC is `17208628f84f5d6ad33f0da3bbbeb27ffcb398eac501a31bd6ad2011e36133a1`. This command does not deploy a contract and does not call `new`. The shop deploy is `near-mailbox`. That contract is the vault. `near-cap` is an outbound spend limit. `near-escrow` is the older deal path. The owner signs

`grok-bot doctor` prints `Foundry: <id> — receiver <account>`.

The command also prints an owner summary and writes `.xray/state/seats/<seat>/near/summary.json` at mode `0600`. The summary names the account, the foundry, the seat, the network, each transaction id with an explorer link when one was printed, the `view_account` balance when this command queried it, the function-call key allowance, gas and fees when the CLI printed them, keys by permission, what was verified, and Listing, Pay, Cap, and Escrow as pending. On mainnet the summary says the faucet was not used, the balance was not queried, and no gig was listed. `near-status` prints that file. No private key and no seed phrase. Every file under `~/.near-credentials` is mode `0600` and every directory there is mode `0700`.

`mintAfterWear` stays the mill plant overlay. This step does not call it.

## Do not

Print a private key or a seed phrase. Publish the `0xray` package. Replace the Groover pin or the Open Wallet. Deploy escrow or vault code. Call `new` on a contract.
