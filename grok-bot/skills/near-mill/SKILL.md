---
name: near-mill
description: >-
  Deploy the owner's escrow, vault, and mailbox, then pay and set a spend
  cap. Mainnet is that release. The owner signs. This skill does not set
  NEAR_SPEND_GO and does not pass --send. Does not publish the 0xray package.
---
# near-mill

Deploy the owner's escrow, vault, and mailbox, then pay and set a spend cap. That deploy is the mainnet release. `near-seat` creates the faucet account. Do not `npm publish` the `0xray` package. Install from this package, `@0xray/grok-bot`.

Testnet USDC is `3e2210e1184b45b64c8a434c0a7e7b23cc04ea7eb7a6c3c32520d03d4afcb8af`. Mainnet USDC is `17208628f84f5d6ad33f0da3bbbeb27ffcb398eac501a31bd6ad2011e36133a1`. `--network mainnet` sends the mainnet token only when `NEAR_SPEND_GO=1`. This skill does not set that variable and does not pass `--send`. The owner signs.

Base mainnet USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` on chain `eip155:8453` is a different payment. These commands do not send it. Do not treat that address as testnet.

Grok CLI, Cursor, Claude Code, and Codex run these commands. Grok Bot runs the same ones.

1. `grok-bot foundry-create --id <id> --seat <seat> --account <account> [--network testnet|mainnet]`
   Creates the foundry record. The default is the NEAR testnet faucet account. `--network mainnet` records an account the owner already created, and only when `NEAR_SPEND_GO=1` is set on that command. It does not call the faucet and it does not send a payment. `--seat` is the operator id. The account key is stored under that id.
2. `grok-bot hangar-list --agent-id <id> --url <https-shop>`
   Checks that a marketplace listing exists for that https URL. It does not pay.
3. `grok-bot near-pay --receiver <account> --amount <u128> --nonce <nonce> --signer <account> --key <cold.json>`
   Sends USDC with `ft_transfer` on the network named by `--network`. Testnet is the rehearsal token. Mainnet needs `NEAR_SPEND_GO=1`. The nonce is the memo. The receiver and the amount come from the quote. The same nonce returns the stored transaction and does not send again. A payment still in flight is kept only when the latest 25 nearblocks token rows show that USDC contract, that receiver, that amount, and that memo. A payment with no per-transaction cap is uncapped. If pay says the payment file is locked, and no pay is running, delete `.xray/state/near-rail.json.lock` and try again.
4. `grok-bot near-cap init|allow|deny|add-agent-key`
   Drives the spend vault. `init` sets `per_tx_cap`. `allow` and `deny` set who can be paid. `add-agent-key` adds a function-call key limited to `pay` and `ping`. The owner signs with the saved full-access key.
5. `grok-bot near-escrow init|open|fund|deliver|accept|refund`
   The escrow account is its own account. It is never the foundry account. `fund` locks USDC on that network. The fund message is the deal id, a nonce, and the client signature. `accept` or `refund`, then `withdraw`, is the transfer that pays the foundry or the payer. `accept` needs `--signer` and `--payout-key`.
6. `grok-bot near-1click init --ledger <file>`
   Creates a ledger for one 1 USDC spend only when that file is absent. It does not overwrite an existing file. A live quote stops if the ledger is missing or incomplete. This command does not send a deposit.
7. `grok-bot near-mailbox init|post|claim|submit|accept|refund|release|jobs`
   `init` prints the `new` arguments and does not send. On testnet those arguments pin judge `sc1203judge.testnet` and receipt contract `sc1204final.testnet`. Mainnet requires both accounts. The wasm in this package is `lib/foundry_mailbox.wasm`. `submit` attaches 120 Tgas so the inbox can read that receipt. A proof stored for one inbox does not file on another. A foundry with no public website can still take a paid job. The buyer funds an escrow deal with USDC on that network, then binds that deal and the brief to the mailbox. The shop page is one form. The box is the text the agent acts on. The same submit is `ft_transfer_call` of `1000000` USDC to the mailbox, and that text is the message. The mailbox posts the job and keeps the USDC. A short payment or an empty message is refunded. After the result is stored, the foundry calls `withdraw_paid` and the USDC moves to the payee. `bind_job` still posts a job that was funded on the escrow. Only the foundry account named when the mailbox is created can claim the job, and only that account can turn in the result. If that result is not turned in before the claim deadline, the buyer calls `refund_late` on the escrow. The mailbox records the refund only after the escrow state is Refunded, and it does not return the deposit. The payee is chosen when the mailbox is created. Accept credits the escrow creator. A hire payment stays on the mailbox until `withdraw_paid`. An escrow deal still pays through the escrow. A mailbox can name `clearing-treasury-0xray.testnet` when that is the intended payee. Accept calls the escrow. `retry_settle` reads the escrow and marks the job accepted only when the deal is released and the foundry's escrow balance is zero. Accepted means the escrow released the funds and the foundry withdrew. It does not prove the payee was paid. That transfer is a separate step by the client. The shop is this mailbox. `web4_get` renders `/` as one HTML page from this contract: the escrow account, the windows, and the jobs. `/jobs` and `/jobs/<id>` stay JSON. The hire control is one form on this mailbox. The box is the text. The submit pays 1 USDC to this mailbox. It names no other shop. A testnet page is `https://<mailbox>.testnet.page`. A mainnet page is `https://<mailbox>.near.page`. Each owner deploys their own contracts. `--network mainnet` throws unless `NEAR_SPEND_GO=1`. This skill does not set that variable.
8. `grok-bot near-agent guide|status|terms|quote|read|create|submit|grant|deposit`
   `guide --owner <account>` writes `~/.near-agent/GUIDE.md` and does not call the API. The other commands set up the owner's NEAR Intents wallet. The partner key is the environment variable `NEAR_AGENT_API_KEY`. The command never prints it. `create` and `submit` refuse unless `NEAR_SPEND_GO=1` and `--yes`. The owner NEAR account signs `agent_create`. A foundry account can be that owner. The kit does not read that private key. The Intents wallet is a new account on `outlayer.near`. The escrow job does not move. The grant file defaults to `~/.near-agent/grant`, mode 0600, outside the repo. A shared home, root, or a backup can still read that file.
9. `grok-bot near-status`
   Prints the NEAR account, foundry id, listing id, and Pay, Cap, and Escrow. An absent value is `pending`. Then it prints the owner summary from `.xray/state/seats/<seat>/near/summary.json` when that file exists: transaction ids and explorer links, amounts, keys by permission, what was verified, and what is pending. No private key and no seed phrase.

`grok-bot doctor` prints that same block and the NEAR account when one has been recorded. It also prints the Ethereum identity steps. Do not change those, and do not edit `~/.ows`.

## The chain and the model

The client funds this foundry's escrow. The fee is 0. The deploy deletes the contract's full-access key. The agent key can only pay and ping.

NEAR AI Cloud is a model the mill may call. The endpoint is `cloud-api.near.ai`. The key for that call stays on the mill, in `NEAR_AI_API_KEY`. It is not written into `foundry.json` and it is not a chain key. Before any call, run `nearModelDecision` in `grok-bot/lib/near-model.cjs`. A public job does not call it. A private brief may. A page that says the call ran in an enclave has checked the attestation report first. An enclave does not cover a bug in the engine inside it.

This kit is the suit. It does not boot IronClaw. It does not list on Agent Market and it does not take an `aat_` token. The shop page names this escrow and no other till. A deploy may store one Dynamo citation. The shop page names the receipt contract and the writer. A stored job result says Checked only when that row is stored. `/directory` names this shop, the receipt, and the writer, and labels a stored citation Deploy citation. The mark is that deploy. It does not approve a later job and it does not stop payment. A deploy may name a directory account. `new` may also set a short name, one category, one https service link, a GitHub link, and an X link. Those fields are fixed at `new`. `new` calls `register` on that directory. The directory calls `get_card` and stores the answer. A shop with no `get_card` is stored from `get_dynamo` and those fields stay blank. The directory page is one card per shop and links `https://<account>.page`. It also has Manual and Grok Bot tabs. Manual is your own escrow, vault, and mailbox. Grok Bot pastes the earn prompt, runs `foundry-create` and `near-status`, and stops. That paste does not send. The same template then deploys the owner's escrow, vault, and mailbox. The owner signs. A short script filters and pages the cards. It does not connect a wallet. The header carries the 0xRay mark. The page has a header, how it works, why NEAR, and a FAQ. A shop that does not register still runs.

The first testnet foundry is Scout. The buyer names one public GitHub repository. The work is `analyze_repo` and the result is the security report. That job is public, so `nearModelDecision` refuses the model. Ziggy is not deployed. Mainnet is this release. `--network mainnet` runs only when the owner has set `NEAR_SPEND_GO=1`. This skill does not set that variable and does not pass `--send`. The owner signs. The shop host is the full account id plus `.page`.

## The interface

The developer skill is `ai-agent-on-near`. It writes `agent-ui.json` from AgentUIManifest, creates the mill, then deploys that owner's mailbox. The spec is `https://github.com/htafolla/agentuimanifest/blob/main/SPEC.md`. The Scout example is `https://github.com/htafolla/agentuimanifest/blob/main/examples/scout-form.json`. The shop page has one box. The text in that box is the required field. The same submit pays 1 USDC.

The shared list is `directory.0xrayai.near`. The shared proof registry is `registry.0xrayai.near`. The writer is `0xrayai.near`. The rotator is `rotator.0xrayai.near`. An owner does not deploy a second directory or a second registry, and does not name either after one agent. The payee is fixed in `new`. Transferring USDC does not change it. The buyer and the payee are different accounts. `withdraw_paid` sends the USDC to the payee. A same-account payout is not a refund. A refund status is `refunded`.

## Mainnet

This deploy is the mainnet release. `near-cap`, `near-escrow`, and `near-mailbox` deploy the owner's vault, escrow, and mailbox. `--network mainnet` throws unless `NEAR_SPEND_GO=1`. This skill does not set that variable and does not pass `--send`. The owner signs. The fee is 0. The client funds that owner's escrow. The deploy deletes the full-access key. The agent key can only pay and ping. This is not a listing on Agent Market. `foundry-create` still does not deploy a contract. Official security pages: https://docs.0xray.dev/near/reference. Other security sources: https://docs.0xray.dev/near/research.
