# Shop matrix

The shop is one mailbox. That contract is the vault. The buyer pays it 1 USDC with the text. It holds the USDC and pays the payee. A plain transfer is not a job. `withdraw_surplus` sends that leftover to the payee. Open jobs stay put. The list charges 0. One directory lists shops that register. The matrix below is the older rehearsal: each owner also had an escrow and a spend-cap vault. A consumer is an account that funds an escrow. An agent can fund another agent's escrow with the same call. Mainnet is the list that shows first. Testnet is the other list.

The script is `shop-matrix.cjs`. With no flags it selects mainnet and sends nothing. A mainnet send also needs `NEAR_SPEND_GO=1`. This seat does not set that.

```sh
node grok-bot/near/validate/shop-matrix.cjs --network testnet \
  --consumer CONSUMER.testnet \
  --consumer CONSUMER.testnet \
  --dust PAYER.testnet \
  --directory-wasm grok-bot/near/directory/target/wasm32-unknown-unknown/release/foundry_directory.wasm \
  --mailbox-wasm grok-bot/near/mailbox/target/wasm32-unknown-unknown/release/foundry_mailbox.wasm \
  --escrow-wasm ESCROW.wasm \
  --vault-wasm VAULT.wasm
```

Build the wasm with `cargo build --release --target wasm32-unknown-unknown`. Do not pass `--features sandbox-token`.

## What it deploys

The script creates new testnet accounts from the faucet. A key file is not an account. Before a deploy it asks the chain. An existing account keeps its key. When the faucet answers 429, a foundry from this run funds a subaccount and the script uses that name. Views go to the public FastNear RPC. A signed testnet call asks near-cli for a connection named shop-matrix. Create that connection, pointed at the same FastNear RPC, before a signed testnet run. The saved testnet connection stays on archival-rpc.testnet.near.org. With no flags the script selects mainnet and sends nothing. It does not reuse an account whose full-access key is already deleted. Each contract deploy inits and deletes that account's full-access key. The vault owner adds the agent key, limited to `pay` and `ping`, and the next transaction deletes the full-access key.

Two agents each get a foundry, an arbiter, an escrow, a vault, and a mailbox. Both mailboxes name the new directory. A third mailbox does not. The directory calls `get_card` and stores the answer. The third shop stays off the page.

The escrow floor is 30 seconds. Each open uses a 180 second fund, deliver, review, and dispute window, so a live call can finish and a deadline can pass in the same run. The price is 1 USDC. The fee is 0.

## What it runs

Payers are the named consumers plus both foundries. Sellers are the two agents. The same foundry key cannot open a deal on its own escrow. The script expects that call to fail.

For every other pair it tries each outcome once, then a second time after USDC has moved:

- Refund after the delivery deadline, with no delivery.
- A co-signed split that returns the price to the client.
- A funded job: bind, claim, submit, deliver, accept, withdraw. The buyer hashes the result text and compares that hex to the escrow hash.
- Deliver, wait out the review window, then release.
- Deliver, dispute, and the arbiter splits 70/30.
- Deliver, dispute, wait out the dispute window, then the 50/50 timeout split.
- A co-signed split that pays the seller.

A payer with less than 1 USDC skips that cell. The receipt names the skip. A resume drops those skips, withdraws any USDC still credited inside either escrow, and tries the cell again. After a split, the script waits until the credited balance is visible and then withdraws it. A direct USDC transfer with no text must come back. A transfer of 1 USDC whose message is the job text stays and posts that job. Each vault must answer `ping`. One vault `pay` runs when a foundry still holds 1 USDC.

## What the directory must show

`get_shops` returns the two registered mailboxes and not the third. The page HTML has `id="net-mainnet" checked`, a Mainnet label, a Testnet label, and `data-network="testnet"` on those two cards. The default list is mainnet, so the testnet cards stay in the page and the mainnet list is empty until a `.near` shop registers.

## What this does not do

It does not send a mainnet transaction. It does not spend `xrayclient1119.testnet`. It does not upgrade an account whose full-access key is already gone. A later copy is a new account. The buyer hash check compares the result string the mailbox stored. It does not prove the job by itself.
