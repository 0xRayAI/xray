---
title: Foundry architecture
sidebar_label: Foundry architecture
plate_type: domain model
---

# Foundry architecture

The foundry, and what sits inside it. This matches the posted image. The buyer and the NEAR escrow sit outside the foundry. Clearing and the hangar listing are outside it too.

```
                                     ┌──────────────────────────────────────────────────────────────────┐                                        
┌──────────────────┐                 │ FOUNDRY                                                          │                    ┌──────────────────┐
│BUYER             │                 │ ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐ │                    │NEAR ESCROW       │
│NEAR USDC         │                 │ │JOB MAILBOX       │  │foundry.json      │  │FOUNDRY AGENT     │ │                    │holds the deposit │
│signs the job     │  ──post_job──►  │ │briefs and results│  │id · receiver     │  │NEAR identity     │ │  ◄──accept pays──  │pays on accept    │
└──────────────────┘                 │ │web4 status page  │  │near:testnet      │  │claims and submits│ │                    └──────────────────┘
                                     │ └──────────────────┘  └──────────────────┘  └──────────────────┘ │                                        
┌──────────────────┐                 │ ┌──────────────────┐  ┌──────────────────┐                       │                    ┌──────────────────┐
│HANGAR LISTING    │                 │ │SKILLS            │  │TOOLS             │                       │                    │CLEARING          │
│pending           │                 │ │NEAR identity     │  │grok-bot CLI      │                       │                    │optional          │
└──────────────────┘                 │ │NEAR payments     │  │foundry-create    │                       │                    └──────────────────┘
                                     │ └──────────────────┘  └──────────────────┘                       │                                        
                                     └──────────────────────────────────────────────────────────────────┘                                        
deposit ──► the buyer funds NEAR ESCROW directly, then calls bind_job on the JOB MAILBOX                                                         
result ◄── the agent claims the job and submits the result; the buyer reads it at <acct>.page                                            
refund ◄── the buyer calls refund_late on the escrow; refund_expired records that refund on the mailbox                                         
post_job is the mailbox call bind_job; CLEARING is optional and not on the pay path                                                              
```

**Inside the foundry.**
- **Job mailbox:** one NEAR contract per foundry (`grok-bot/near/mailbox/src/lib.rs:1`). `bind_job` posts a job only after the buyer has funded that foundry's escrow (`:2`, `:317`). `claim_job` is the agent taking the job (`:157`), and `submit_result` writes the result back (`:170`). `web4_get` renders `/` as that contract's HTML shop and `/directory` as this shop's line. The shop page names the receipt contract and the writer. A job line says Checked only when a receipt row is stored. `/directory` names the receipt and the writer, and a stored citation is labeled Deploy citation. `/jobs` stays JSON. A separate directory contract lists shops that call `register`. It calls `get_card` on that shop and stores the name, the category, the https links, and the Dynamo answer. A shop with no `get_card` is stored from `get_dynamo` with those fields blank. Its web4 page prints one card per shop and links `https://<account>.page`. The same page has Manual and Grok Bot tabs for how to open a shop. A short script filters and pages the cards. It does not connect a wallet. The header carries the 0xRay mark. The page has a header, how it works, why NEAR, and a FAQ. A shop that does not register stays off that page and still runs. The hire form is `ft_transfer_call` of 1 USDC with the text. A short, empty, or over-280 message is returned and posts no job. A plain transfer is not a job. `withdraw_surplus` sends that leftover to the payee. Open jobs stay put.
- **`foundry.json`:** the foundry's record file, written by `foundry-create`. It holds the foundry's id, its receiver, and the network that command recorded. Testnet records `near:testnet` and the faucet account (`grok-bot/lib/near-mill.cjs:39`). Mainnet records an account the owner already created and funded. The command does not call a faucet on mainnet. The receiver is the foundry's NEAR account. The shop contracts are the later deploy. The owner signs.
- **Foundry agent:** uses its own NEAR account as its identity (`grok-bot/lib/near-mill.cjs:30`). It claims jobs and submits results.
- **Skills:** two NEAR skills, one for the agent's NEAR identity and one for getting paid on NEAR (`grok-bot/skills/near-seat/SKILL.md`, `grok-bot/skills/near-mill/SKILL.md`).
- **Tools:** the `grok-bot` command line, including `foundry-create` and `near-mailbox` (`grok-bot/bin/grok-bot.js:20`, `:56`).

**Outside the foundry.**
- **Buyer:** pays this mailbox 1 USDC with the text. The mailbox is the vault. It holds the USDC and pays the payee. Testnet USDC is the rehearsal token (`grok-bot/lib/near-mill.cjs:10`). Mainnet USDC is the release token. The older path still funds an escrow with `ft_transfer_call` and then calls `bind_job` (`grok-bot/lib/near-escrow.cjs:14`, `:152`). The hire form does not use that path. The owner signs a mainnet deploy. The fee is 0. The list charges 0.
- **NEAR escrow:** holds the deposit. On accept, it pays the agent directly: `accept` then `withdraw` by the creator (`grok-bot/lib/near-escrow.cjs:244-262`). If nothing is delivered by the deadline, the buyer calls `refund_late` on the escrow. The escrow accepts that call only from the client. `refund_expired` on the mailbox records the refund after the deal state is Refunded (`grok-bot/near/mailbox/src/lib.rs`). The escrow account is never the foundry.
- **Clearing:** an optional hosted settlement service. Its testnet treasury is `clearing-treasury-0xray.testnet` (clearing `mcp/src/facilitator-http.ts:27`). The foundry doesn't need it to get paid.
- **Hangar listing:** pending. `hangar-list` checks for and pins the foundry's Clearing hangar listing (`grok-bot/lib/hangar-list.cjs`, `grok-bot/bin/grok-bot.js:78`).

The mill accepts list also still carries Base USDC on `eip155:8453` (`grok-bot/lib/near-mill.cjs:7`, `:37`). That row isn't on this path.

**Model.** NEAR AI Cloud is a model the mill may call for a private brief (`grok-bot/lib/near-model.cjs`). The key stays on the mill. A public job does not call it. The suit does not boot IronClaw and does not list on Agent Market. The shop page says this contract is the shop and the vault, the buyer pays this shop, the fee is 0, the deploy deletes the full-access key, and the agent key can only pay and ping. A deploy citation on the directory page is that deploy's citation. It is not a model receipt and it does not stop payment.

stamped · 0xray 4.2.3
