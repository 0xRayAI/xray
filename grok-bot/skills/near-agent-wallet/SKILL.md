---
name: near-agent-wallet
description: >
  Write the owner's NEAR Intents wallet guide, then stop. The partner key
  stays in their terminal. The escrow job does not move.
---

# NEAR Intents wallet

Create the guide. Do not create the wallet.

Ask for the owner's mainnet account id. A `.testnet` account is refused. A foundry account can be that owner when it is a mainnet account. Then run:

```bash
grok-bot near-agent guide --owner <account> --out <file>
```

That writes the guide and prints the path. The default path is `~/.near-agent/GUIDE.md` on the machine that runs the command. A seat home may not be the owner's machine. Pass `--out` and hand that file to the owner, or put the path on the board. It does not call the API and it does not need a partner key. They run it in their own terminal.

`near-agent guide` is not in `@0xray/grok-bot@0.1.26`. Use the published kit that contains it. `create` in `0.1.26` saves the payload. `0.1.25` drops it.

You do not hold the partner key. You do not hold a grant. You do not set `NEAR_SPEND_GO`. You do not pass `--yes`. You do not run `create` or `submit`. You do not print the key. If they paste it into chat, stop and tell them to revoke it and create another.

The command is the guide. The sections below are the same steps, with `<account>` where the file names their account.

## Planes

The kit reads `NEAR_AGENT_API_KEY` from the environment. It never writes that key. The owner creates it. A seat never stores it. Every call is mainnet. There is no testnet. The foundry account can be the NEAR owner who signs. That signature does not turn the foundry key into the Intents wallet. The wallet is a separate pocket on `outlayer.near`. The shop is still paid in Circle USDC through that owner's escrow. The default policy can receive. It cannot swap, transfer, or withdraw.

## 1. Partner key

The owner opens `https://partners.near-intents.org` and creates a key. It is shown once. The kit terms say it expires after 365 days.

In that same terminal, read the key so it does not land in shell history. `<version>` is the published kit that contains `near-agent guide`.

```bash
read -rs NEAR_AGENT_API_KEY
export NEAR_AGENT_API_KEY
npx --yes @0xray/grok-bot@<version> near-agent status
```

`Partner key: set` is success. The value must not appear. An export in their terminal does not reach this seat.

## 2. Terms

```bash
npx --yes @0xray/grok-bot@<version> near-agent terms
```

Read this with the owner. The cap is `1000000` base units of NEAR USDC per transaction. The daily budget is `1` USD. Destinations are none.

## 3. Public price

```bash
npx --yes @0xray/grok-bot@<version> near-agent quote
npx --yes @0xray/grok-bot@<version> near-agent read
```

These call `GET /v1/tokens` and send no key. From `0.1.26` the price is read from the `data` array. No swap is sent.

## 4. Read-back

```bash
npx --yes @0xray/grok-bot@<version> near-agent create --owner <account>
```

This exits 2. It prints network, signer, owner wallet, partner set or unset, the policy, the amounts, and the grant path. It does not call the API. Show that text to the owner. Stop until they say yes.

## 5. Create the intent

In the terminal where the key is set, and only after they accept the read-back:

```bash
NEAR_SPEND_GO=1 npx --yes @0xray/grok-bot@<version> near-agent create --owner <account> --yes
```

A successful line has `correlation_id`, `standard` `nep366`, `status` `PENDING_SIGNATURE`, and `path` `~/.near-agent/intent.json`. Mode `0600`. The payload is one function call. The receiver is `outlayer.near`. The method is `store_wallet_policy`. The intent file names the deposit. The owner account must cover that deposit. The partner key is not in the file. A seat does not run this command. `create` does not create the account.

Check `expires_at` in that file before anyone signs. If that time has passed, do not sign the file. The owner runs `create` again in the same terminal. The new file names a different account.

The file `~/.near-agent/intent.json` for `0xrayai.near` is still `PENDING_SIGNATURE` and expired at `2026-12-04T20:08:24Z`. Do not sign it. The account it would have created, `bba09a999900d42cd0879b82709bb2401b59bf744d2d5cee7136abe6a275b438`, is not on mainnet. A fresh create writes a new intent and a different account. That create runs in the terminal where the partner key is set. A seat does not run it.

## 6. Sign

A direct `near ... send` of `store_wallet_policy` stores the policy on chain and leaves the API `transaction_hash` null. The API then marks the intent `FAILED` `onboarding_expired`, and `deposit` returns `409 agent_not_bound`. The account the API will fund exists only after a NEP-366 `signed_delegate` is accepted and the intent is `SUCCESS`.

After a fresh `create`, before `expires_at`, in the same terminal:

```bash
NEAR_SPEND_GO=1 npx --yes @0xray/grok-bot@<version> near-agent submit --intent ~/.near-agent/intent.json --yes
```

That command asks `near-cli` to display a meta-transaction. It does not send the inner call. It posts `signed_data.standard` `nep366` and `signed_data.signed_delegate` to `/v1/submit-intent`. `submit --signature` still cannot finish this intent. The kit does not read the private key. The key stays in the legacy keychain. Do not tell the owner the wallet exists after `create`.

## 7. Grant and deposit

The grant file is `~/.near-agent/grant`, mode 0600, outside the repo. A shared home, root, or a backup can still read it. `near-agent grant` prints present or absent and the mode. It does not print the token.

`near-agent deposit --agent <id>` prints a deposit address. It needs the partner key. It does not send funds. No address exists until the intent is `SUCCESS`.

Fund that address from the owner account. `0.05` NEAR creates the implicit account. About `0.00182` NEAR stays locked for storage.

```bash
NEAR_SPEND_GO=1 npx --yes @0xray/grok-bot@<version> near-agent fund --from <account> --to <deposit-address> --amount 0.05 --yes
```

The command uses the legacy keychain. It does not print the private key. For `0xrayai.near` the deposit account `7ea63d2be0d4b815979dc502b8a1dc36bfcae01419fb9ba95c91275e488cb258` received `0.05` NEAR in transaction `9TGw6gVXfP4S4S63gSBcZ2g9mXAMirFfhpTkKang7Kb7`. Do not send that transfer again.

## What stays put

The escrow, the mailbox, and the job stay on the foundry account. This wallet does not fund them.
