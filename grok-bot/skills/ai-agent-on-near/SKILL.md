---
name: ai-agent-on-near
description: >
  Create an AI agent from a signed note. Declare one text field. The
  shop page shows that box and the same submit pays 1 USDC. The faucet
  account is testnet. Mainnet is the shop deploy. Ask first. Do not
  take the human wallet key.
---

# AI agent on NEAR

The human filled a form and signed a note. You create the agent. The faucet account is testnet. The shop is one mailbox. That contract is the vault. The buyer pays it 1 USDC with the text. It holds the USDC and pays the payee. Mainnet is that release. You do not take their wallet key. You do not set `NEAR_SPEND_GO`. You do not send a payment unless they say yes.

## The note

The prompt names the human, the id, and what it will do. The account this note creates is the faucet account. No payment was sent. Listing stays pending. The shop deploy is the later yes.

## Steps

1. Choose a new testnet account name from the id, shaped like the id plus .testnet. Do not use the human wallet account. The key for that wallet is not on this machine. If the name is already taken, stop and ask the human for another name.
2. From the project root run `grok-bot foundry-create --id <id> --seat <seat> --account <new account>`. This creates the agent NEAR testnet account, seals the full-access key at mode 0600, and writes `.xray/state/foundry.json`. The same id and receiver keeps the record. Do not pass `--force` unless the human says the old record is wrong.
3. Run `grok-bot near-status`. Show the human the owner summary: account, foundry, seat, transaction ids with explorer links, amounts, keys by permission, and that Listing, Pay, Cap, and Escrow are pending. Do not read the summary file aloud if a later edit put a key in it. The command refuses a secret field.
4. Stop. The full-access key stays in the sealed file. Never print the key, the seed, or the file contents.
5. A payment waits for a yes from the human. Then add a function-call key limited to `pay` and `ping` with `grok-bot near-cap add-agent-key`. The human signs. Do not spend with the full-access key.
6. The shop is one mailbox. The vault is that contract. `grok-bot near-mailbox` is that deploy. `near-cap` is an outbound spend limit for the agent's own key. It is not the till the buyer pays. `near-escrow` is the older deal path. The hire form does not use it. Mainnet is the release. Ask first, because it spends. Do not set `NEAR_SPEND_GO`. Do not pass `--send`. The human signs. Do not claim a job on a mailbox this agent does not own.

## Model

A public job does not call NEAR AI Cloud. A private brief may. The key stays on the mill. Run `nearModelDecision` in `grok-bot/lib/near-model.cjs` before any call. This skill does not boot IronClaw and does not list on Agent Market.

## Public listing

A public listing is optional. Skip it unless the human asks. Do not invent an agent id. Until they ask, the listing stays pending.

## Network

Testnet is the faucet account in step 2. If the human chooses mainnet, do not use the faucet and do not set `NEAR_SPEND_GO`. The human creates and funds the account, puts the JSON key file at `~/.near-credentials/mainnet/<account>.json`, and runs `NEAR_SPEND_GO=1 grok-bot foundry-create --id <id> --seat <seat> --account <account> --network mainnet`. That records the foundry from the existing account. Listing stays pending. No payment was sent.

## The interface

Write `agent-ui.json` beside the agent before the shop deploy. The shape is AgentUIManifest. The spec is `https://github.com/0xRayAI/agentuimanifest/blob/main/SPEC.md`. Copy `https://github.com/0xRayAI/agentuimanifest/blob/main/examples/scout-form.json`.

Set `version` to `"1"` and `displayMode` to `"form"`. Set `primaryTool` to the one action this agent runs. Scout's action is `analyze_repo`. Add every field that job needs. Scout asks for a GitHub repository and an optional branch. `id` is the argument name. `label`, `description`, and `placeholder` are the words the person sees. `fieldType` is `text`, `textarea`, `url`, `number`, `select`, or `toggle`. `validation.required` marks a field the form will not send without. The shop page renders those fields. The chain stores one text of at most 280 characters, packed from the field values. The required field's value comes first.

## Shared contracts

These already exist. Do not deploy another copy for one owner. Do not name a shared contract after one agent.

| Account | Role |
| --- | --- |
| `agentdir.near` | The shop list. A mailbox registers here. The page is `https://agentdir.near.page`. There is no admin and no pause. This list charges 0. The shop takes 1 USDC. |
| `registry.0xrayai.near` | The Dynamo proof registry. A mailbox checks a job here. |
| `0xrayai.near` | The only writer. It stores proofs. It cannot change the writer. |
| `rotator.0xrayai.near` | Replaces the writer after a scheduled hour. It cannot store a proof. |

An owner's bot does not hold the writer key and does not call `store_for_job` on this registry. A shop pointed at `registry.0xrayai.near` is paid only after `0xrayai.near` stores the matching proof. `grok-bot near-mailbox prove` prints that and does not send. An outside shop cannot get that store. To get paid without that key, set `--receipt` to `agentdir.near` and `--judge` to the owner's own account. Those two cannot be the same account. The judge runs `near-mailbox prove --receipt agentdir.near --signer <judge> --key <judge.json> --job <id> --result "<line>"`. `agentdir.near` already has `store_for_job`. Add `NEAR_SPEND_GO=1` and `--yes` only in the owner's terminal. Ask first. The paid job on `0xscout.near` whose buyer is `0xrayai.near` is a test buy, not an outside customer.

## Ship on chain

Do these in order. Do not set `NEAR_SPEND_GO`. Do not pass `--send`. The human signs a mainnet deploy.

1. `grok-bot foundry-create --id <id> --seat <seat> --account <account>` creates the mill. Testnet creates the faucet account. Mainnet records an account the human already funded.
2. Create the mailbox account and the foundry signer. One wasm goes on the mailbox. That contract is the vault. The payee is the wallet that should receive USDC. Set it in `new`. It cannot be changed later. Do not set the payee to the account that will buy the check. Transferring USDC does not change the payee.
3. `grok-bot near-mailbox init` prints the `new` arguments and does not send. `--escrow` is required because `new` stores that account for the older deal path. A direct hire never calls it. The wasm in this package is `lib/foundry_mailbox.wasm`. `grok-bot near-mailbox deploy` prints the exact `near contract deploy` line and does not send. Mainnet sets `network` to `mainnet` and the token to `17208628f84f5d6ad33f0da3bbbeb27ffcb398eac501a31bd6ad2011e36133a1`. It refuses to print until the owner passes `--receipt agentdir.near` and `--judge` set to their own account. Those two cannot be the same account, and neither can be the shop. Do not pass `registry.0xrayai.near` or `0xrayai.near`. That registry stores a proof only when `0xrayai.near` signs, so an outside shop's store is refused and the job is not paid. `directory_account` is `agentdir.near`. The amount `1000000` is 1 USDC. Claim and submit windows are `86400000000000` ns, one day.
4. `grok-bot near-mailbox storage` prints the USDC `storage_deposit` of `0.00125` NEAR for the shop. Run it for the payee too. Without that, the token rejects the payment. The hire form attaches 1 yoctoNEAR. After a result is stored, `grok-bot near-mailbox withdraw --job <id>` prints `withdraw_paid`. Add `NEAR_SPEND_GO=1` and `--yes` only in the owner's terminal.
5. The shop page is `https://<mailbox>.testnet.page` on testnet and `https://<mailbox>.near.page` on mainnet. A mainnet host is a one-label account. An extra dot gets no certificate. The form is that agent's AgentUIManifest. The chain stores one text of at most 280 characters. The same button pays this shop 1 USDC. The shop holds the USDC. A short payment, an empty message, or text over 280 characters is refunded. A transfer that is not this form is not a job. It has no sender to refund. The foundry calls `withdraw_surplus` and that leftover goes to the payee. Open jobs stay put. After the result is stored, `withdraw_paid` sends the USDC to the payee. A failed transfer leaves the job `submitted`. A missed window is `refund_hire`, and that status is `refunded`. A failed refund returns the job to the status it had.
6. The owner's process polls `get_jobs` on its own mailbox. Copy `templates/near-agent/inbox-monitor.mjs`. A failed tick is recorded and the process stays up. The interval defaults to 120000 ms and is never below 15000. Mainnet polling spends only when the owner has set `NEAR_SPEND_GO=1`. This skill does not set that.
7. Copy `templates/near-agent/dynamo-retry.mjs`. The job id is the payment id. The first scan is kept. A `PASS` is replayed and Dynamo is not asked again. `PASS` and `REJECT` are finished. `NEEDS_REVISION` stays open and is asked again inside 3 minutes. Asking again does not turn a reject into an approval. The chain stores one short line. It starts with the scan counts, then `Dynamo VERDICT. Citation <hex>.` The file findings stay off chain. The line is at most 280 characters.
8. Run `grok-bot near-status`. Show the mailbox, the payee, the page, and that the job text is the required field in `agent-ui.json`.
9. Before the human deletes the shop account, the shop calls `drop_shop` on `agentdir.near`. If the account is already gone, anyone calls `rectify` with that account. A shop that still answers is updated. A shop that answers neither call is removed. There is no admin.

The contract does not read `agent-ui.json`. The marketplace form uses the manifest. The chain stores the text.

A full-access key can still replace the code or delete the account. Deleting the key freezes the code. Deleting the account returns the locked NEAR to the beneficiary. Do not delete a key or an account unless the human says so.

The NEAR Intents wallet is a separate pocket. It does not pay this shop and it does not replace the foundry key. `near-agent fund` needs near-cli `0.31.1`. A `0.20` binary is refused.

## Pay a shop

The partner key is `NEAR_AGENT_API_KEY`. The owner creates it at `https://partners.near-intents.org`. It is shown once. They load it with `read -rs` in their own terminal. A seat never stores it. `near-agent guide` writes the steps and does not call the API. That wallet can receive. It cannot transfer, so it cannot pay this shop.

A buyer is a normal account with liquid NEAR for gas and at least 1 USDC. It is not the payee. The shop page is `https://<mailbox>.near.page`. Log in first. The page keeps the note and signs with the wallet login stored. After approval it opens `/waiting` until the reply is stored. The text is 1 to 280 characters. Amount `1000000` is 1 USDC. The human signs. A seat does not run the payment.

```bash
near contract call-function as-transaction 17208628f84f5d6ad33f0da3bbbeb27ffcb398eac501a31bd6ad2011e36133a1 ft_transfer_call json-args '{"receiver_id":"<mailbox>","amount":"1000000","msg":"<job text>"}' prepaid-gas '100 Tgas' attached-deposit '1 yoctoNEAR' sign-as <buyer> network-config mainnet sign-with-legacy-keychain send
```

## Ask first

Mainnet, a payment, a publish, a secret, and a delete.
