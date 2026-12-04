---
name: near-agent-wallet
description: >
  Write the owner's NEAR Intents wallet guide, then stop. The partner key
  stays in their terminal. The escrow job does not move.
---

# NEAR Intents wallet

Create the guide. Do not create the wallet.

Ask for the owner's NEAR account id. A foundry account can be that owner. Then run:

```bash
grok-bot near-agent guide --owner <account>
```

That writes `~/.near-agent/GUIDE.md` and prints the path. It does not call the API and it does not need a partner key. Read the file. Hand it to the owner. They run it in their own terminal.

You do not hold the partner key. You do not hold a grant. You do not set `NEAR_SPEND_GO`. You do not pass `--yes`. You do not run `create` or `submit`. You do not print the key. If they paste it into chat, stop and tell them to revoke it and create another.

The command is the guide. The sections below are the same steps, with `<account>` where the file names their account. Kit `0.1.26` or later. `0.1.25` drops the payload.

## Planes

The kit reads `NEAR_AGENT_API_KEY` from the environment. It never writes that key. The owner creates it. A seat never stores it. Every call is mainnet. There is no testnet. The foundry account can be the NEAR owner who signs. That signature does not turn the foundry key into the Intents wallet. The wallet is a separate pocket on `outlayer.near`. The shop is still paid in Circle USDC through that owner's escrow. The default policy can receive. It cannot swap, transfer, or withdraw.

## 1. Partner key

The owner opens `https://partners.near-intents.org`. That page redirects to a WorkOS sign-in. They create a key. It is shown once and expires after 365 days. The portal allows 10 live keys. A key from before this portal returns `401 api_key_retired`.

In that same terminal:

```bash
export NEAR_AGENT_API_KEY='paste-the-key-here'
npx --yes @0xray/grok-bot@0.1.26 near-agent status
```

`Partner key: set` is success. The value must not appear. An export in their terminal does not reach this seat.

## 2. Terms

```bash
npx --yes @0xray/grok-bot@0.1.26 near-agent terms
```

Read this with the owner. The cap is `1000000` base units of NEAR USDC per transaction. The daily budget is `1` USD. Destinations are none.

## 3. Public price

```bash
npx --yes @0xray/grok-bot@0.1.26 near-agent quote
npx --yes @0xray/grok-bot@0.1.26 near-agent read
```

These call `GET /v1/tokens` and send no key. From `0.1.26` the price is read from the `data` array. No swap is sent.

## 4. Read-back

```bash
npx --yes @0xray/grok-bot@0.1.26 near-agent create --owner <account>
```

This exits 2. It prints network, signer, owner wallet, partner set or unset, the policy, the amounts, and the grant path. It does not call the API. Show that text to the owner. Stop until they say yes.

## 5. Create the intent

In the terminal where the key is set, and only after they accept the read-back:

```bash
NEAR_SPEND_GO=1 npx --yes @0xray/grok-bot@0.1.26 near-agent create --owner <account> --yes
```

A successful line has `correlation_id`, `standard` `nep366`, `status` `PENDING_SIGNATURE`, and `path` `~/.near-agent/intent.json`. Mode `0600`. The payload is one function call. The receiver is `outlayer.near`. The method is `store_wallet_policy`. The deposit on the live intent was `16670000000000000000000` yoctoNEAR, about 0.01667 NEAR. The owner account must cover the deposit named in the file. The partner key is not in the file. A seat does not run this command.

## 6. Sign

The owner signs that call from their own NEAR wallet. The kit does not read the private key. The API asks for a NEP-366 `signed_delegate`. `near-agent submit --signature` only accepts a hex signature, so it cannot finish this intent. Status stays `PENDING_SIGNATURE` until a `signed_delegate` is submitted. Do not tell the owner the wallet exists after `create`.

## 7. Grant and deposit

The grant file is `~/.near-agent/grant`, mode 0600, outside the repo. A shared home, root, or a backup can still read it. `near-agent grant` prints present or absent and the mode. It does not print the token.

`near-agent deposit --agent <id>` prints a deposit address. It needs the partner key. It does not send funds. No address exists until the wallet is created.

## What stays put

The escrow, the mailbox, and the job stay on the foundry account. This wallet does not fund them.
