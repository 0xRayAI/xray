# Near agent setup

The episode is the mainnet shop loop and the kit text that still described an older loop.

What held: one mailbox, and that contract is the vault. One text box, 1 USDC, a Dynamo proof on a registry, and `withdraw_paid` to a payee that is not the buyer. The shop holds the USDC. A failed transfer does not mark the job paid. A plain transfer is not a job. `withdraw_surplus` sends that leftover to the payee. The list charges 0. The watcher polls `get_jobs`, retries `NEEDS_REVISION`, and treats `PASS` and `REJECT` as finished. Asking again does not change a reject into an approval.

What failed when the names and roles were wrong: a shared registry and directory were named after Scout, then deleted, and the locked NEAR came back only by deleting those accounts. The payee cannot be changed by moving USDC. A buyer who is also the payee looks like a refund. A full-access key still on the account means the code is upgradable. The directory has no admin. The registry writer stores proofs. The rotator replaces the writer. An owner's bot does not hold the writer key.

The kit skill `ai-agent-on-near`, the marketplace copy `templates/near-agent/`, `SKILLS.md`, and `llms.txt` now say that. They do not tell an owner to deploy a second directory or a second registry.
