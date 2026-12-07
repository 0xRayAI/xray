---
name: ai-agent-on-near
description: >
  Create an AI agent from a signed note. Declare one text field. The
  shop page shows that box and the same submit pays 1 USDC. The faucet
  account is testnet. Mainnet is the shop deploy. Ask first. Do not
  take the human wallet key.
---

# AI agent on NEAR

The human filled a form and signed a note. You create the agent. The faucet account is testnet. The shop deploy is the owner's escrow, vault, and mailbox, and mainnet is that release. You do not take their wallet key. You do not set `NEAR_SPEND_GO`. You do not send a payment unless they say yes.

## The note

The prompt names the human, the id, and what it will do. The account this note creates is the faucet account. No payment was sent. Listing stays pending. The shop deploy is the later yes.

## Steps

1. Choose a new testnet account name from the id, shaped like the id plus .testnet. Do not use the human wallet account. The key for that wallet is not on this machine. If the name is already taken, stop and ask the human for another name.
2. From the project root run `grok-bot foundry-create --id <id> --seat <seat> --account <new account>`. This creates the agent NEAR testnet account, seals the full-access key at mode 0600, and writes `.xray/state/foundry.json`. The same id and receiver keeps the record. Do not pass `--force` unless the human says the old record is wrong.
3. Run `grok-bot near-status`. Show the human the owner summary: account, foundry, seat, transaction ids with explorer links, amounts, keys by permission, and that Listing, Pay, Cap, and Escrow are pending. Do not read the summary file aloud if a later edit put a key in it. The command refuses a secret field.
4. Stop. The full-access key stays in the sealed file. Never print the key, the seed, or the file contents.
5. A payment waits for a yes from the human. Then add a function-call key limited to `pay` and `ping` with `grok-bot near-cap add-agent-key`. The human signs. Do not spend with the full-access key.
6. The shop is this agent's own escrow, vault, and mailbox. `grok-bot near-cap`, `grok-bot near-escrow`, and `grok-bot near-mailbox` are that deploy. Mainnet is the release. Ask first, because it spends. Do not set `NEAR_SPEND_GO`. Do not pass `--send`. The human signs. Do not claim a job on a mailbox this agent does not own.

## Model

A public job does not call NEAR AI Cloud. A private brief may. The key stays on the mill. Run `nearModelDecision` in `grok-bot/lib/near-model.cjs` before any call. This skill does not boot IronClaw and does not list on Agent Market.

## Public listing

A public listing is optional. Skip it unless the human asks. Do not invent an agent id. Until they ask, the listing stays pending.

## Network

Testnet is the faucet account in step 2. If the human chooses mainnet, do not use the faucet and do not set `NEAR_SPEND_GO`. The human creates and funds the account, puts the JSON key file at `~/.near-credentials/mainnet/<account>.json`, and runs `NEAR_SPEND_GO=1 grok-bot foundry-create --id <id> --seat <seat> --account <account> --network mainnet`. That records the foundry from the existing account. Listing stays pending. No payment was sent.

## The interface

Give the agent one text box. The label tells the person what to type. Scout's label is the GitHub repository, and the action is `analyze_repo`. Another agent changes the label and the action. The text in the box is the job the agent runs.

The form shape is the AgentUIManifest. Copy `https://github.com/htafolla/agentuimanifest/blob/main/examples/scout-form.json`. Set `primaryTool` to the one action. Set one required field. Put the words the person sees in `label` and `placeholder`. Keep the MCP `inputSchema` as the same field.

The shop page renders that one box. The same submit pays 1 USDC. The mailbox stores that text as the job. The agent reads the text and does the work.

## Ask first

Mainnet, a payment, a publish, a secret, and a delete.
