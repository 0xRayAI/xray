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

These commands are in `@0xray/grok-bot@0.1.35`. `create` saves the payload. `0.1.25` drops it.

You do not hold the partner key. You do not hold a grant. You do not set `NEAR_SPEND_GO`. You do not pass `--yes`. You do not run `create` or `submit`. You do not print the key. If they paste it into chat, stop and tell them to revoke it and create another.

The command is the guide. The sections below are the same steps, with `<account>` where the file names their account.

## Planes

The kit reads `NEAR_AGENT_API_KEY` from the environment. It never writes that key. The owner creates it. A seat never stores it. Every call is mainnet. There is no testnet. The foundry account can be the NEAR owner who signs. That signature does not turn the foundry key into the Intents wallet. The wallet is a separate pocket on `outlayer.near`. The default policy can receive. It cannot swap, transfer, or withdraw. `create` accepts `--actions transfer,swap,withdraw`, `--destinations acct.near,shop.near`, `--per-tx`, `--daily`, `--weekly`, `--monthly`, `--hourly`, and `--owner-approval yes|no`. The dry run prints those lines before any signature. `NEAR_SPEND_GO=1` and `--yes` still gate `create` and `submit`. A shop payee has to be a NEAR account. `deposit` prints the Intents NEAR address when the API returns one. That address can be the shop payee, so the 1 USDC lands in the Intents wallet. Moving it out needs `withdraw` or `transfer` in the policy, a destination on the allowlist, and the owner signature. The default policy cannot pay a shop or withdraw.

## 1. Partner key

The owner opens `https://partners.near-intents.org` and creates a key. It is shown once. The kit terms say it expires after 365 days.

In that same terminal, read the key so it does not land in shell history.

```bash
read -rs NEAR_AGENT_API_KEY
export NEAR_AGENT_API_KEY
npx --yes @0xray/grok-bot@0.1.35 near-agent status
```

`Partner key: set` is success. The value must not appear. An export in their terminal does not reach this seat.

## 2. Terms

```bash
npx --yes @0xray/grok-bot@0.1.35 near-agent terms
```

Read this with the owner. The cap is `1000000` base units of NEAR USDC per transaction. The daily budget is `1` USD. Destinations are none.

## 3. Public price

```bash
npx --yes @0xray/grok-bot@0.1.35 near-agent quote
npx --yes @0xray/grok-bot@0.1.35 near-agent read
```

These call `GET /v1/tokens` and send no key. The price is read from the `data` array. No swap is sent.

## 4. Read-back

```bash
npx --yes @0xray/grok-bot@0.1.35 near-agent create --owner <account>
```

This exits 2. It prints network, signer, owner wallet, partner set or unset, the policy, the amounts, and the grant path. It does not call the API. Show that text to the owner. Stop until they say yes.

## 5. Create the intent

In the terminal where the key is set, and only after they accept the read-back:

```bash
NEAR_SPEND_GO=1 npx --yes @0xray/grok-bot@0.1.35 near-agent create --owner <account> --yes
```

A successful line has `correlation_id`, `standard` `nep366`, `status` `PENDING_SIGNATURE`, and `path` `~/.near-agent/intent.json`. Mode `0600`. The payload is one function call. The receiver is `outlayer.near`. The method is `store_wallet_policy`. The intent file names the deposit. The owner account must cover that deposit. The partner key is not in the file. A seat does not run this command. `create` does not create the account.

`create` prints `expires_at` and says you have about 10 minutes. If that time has passed, do not sign the file. The owner runs `create` again. The new file names a different account. A seat does not run `create`.

## 6. Sign

A direct `near ... send` of `store_wallet_policy` stores the policy on chain and leaves the API `transaction_hash` null. The API then marks the intent `FAILED` `onboarding_expired`, and `deposit` returns `409 agent_not_bound`. The account the API will fund exists only after a NEP-366 `signed_delegate` is accepted and the intent is `SUCCESS`.

After a fresh `create`, before `expires_at`, in the same terminal:

```bash
NEAR_SPEND_GO=1 npx --yes @0xray/grok-bot@0.1.35 near-agent submit --intent ~/.near-agent/intent.json --yes
```

That command signs the delegate from `~/.near-credentials/mainnet/<account>.json` and posts it. It does not broadcast the inner call. `--signature` is an error. The kit does not print the private key. Before it reads the key it prints the signer, receiver, method, deposit, gas and `expires_at` from the intent file, and it refuses anything but one `FunctionCall` of `store_wallet_policy` on `outlayer.near` with a deposit up to `0.05` NEAR and gas up to `100` Tgas (exit 2). The credentials file must be mode `0600` and its `public_key` must match its private key. If the credentials file is missing, the command names the path and the JSON fields to save. Do not tell the owner the wallet exists after `create`.

## 7. Grant and deposit

The grant file is `~/.near-agent/grant`, mode 0600, outside the repo. A shared home, root, or a backup can still read it. `near-agent grant` prints present or absent and the mode. It does not print the token.

`near-agent deposit --agent <id>` prints the agent id and the deposit address. It needs the partner key. It does not send funds. No address exists until the intent is `SUCCESS`.

`create` saves the grant token at `~/.near-agent/grant`, mode 0600. It does not print the token. `submit` prints `grant_install` when the API returns it.

Fund the deposit address from the owner account. `0.05` NEAR is enough to create the implicit account. `fund` needs near-cli-rs `0.31.1`, the same line as the testnet path, and the same credentials file.

```bash
NEAR_SPEND_GO=1 npx --yes @0xray/grok-bot@0.1.35 near-agent fund --from <account> --to <deposit-address> --amount 0.05 --yes
```

## What stays put

The escrow, the mailbox, and the job stay on the foundry account. This wallet does not fund them.

## Pay a shop

This wallet cannot pay a shop. The default policy can receive. It cannot transfer, swap, or withdraw.

A buyer is a normal mainnet account. It is not this Intents pocket, and it is not the payee. It needs liquid NEAR for gas and at least 1 USDC. Register that account for USDC storage before the first transfer. The token is `17208628f84f5d6ad33f0da3bbbeb27ffcb398eac501a31bd6ad2011e36133a1`. The amount `1000000` is 1 USDC. The message is the job, 1 to 280 characters.

The shop page is `https://<mailbox>.near.page`. Log in first. The page keeps the note and signs with the wallet that login stored. After the wallet approves, the page opens `/waiting` until the reply is stored.

The same payment from the buyer's key file, after the owner says yes. A seat does not run it and does not hold the buyer key. The buyer needs enough liquid NEAR to cover `100 Tgas`.

```bash
near contract call-function as-transaction 17208628f84f5d6ad33f0da3bbbeb27ffcb398eac501a31bd6ad2011e36133a1 ft_transfer_call json-args '{"receiver_id":"<mailbox>","amount":"1000000","msg":"<job text>"}' prepaid-gas '100 Tgas' attached-deposit '1 yoctoNEAR' sign-as <buyer> network-config mainnet sign-with-legacy-keychain send
```

A short payment, an empty message, or text over 280 characters is refunded. A transfer with no message is not a job.
