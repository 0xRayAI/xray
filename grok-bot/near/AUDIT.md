# NEAR audit record

The review method is [near-audit](../skills/near-audit/SKILL.md). This file is the latest record. A review names severity, file, function, impact, and fix.

## 2026-12-07 — package mailbox and directory

Verdict: CLEAR for `grok-bot/near/mailbox/src/lib.rs` and `grok-bot/near/directory/src/lib.rs` in this package. The 2026-12-04 section below is the earlier review of the chrono sources. That section still records that it does not cover `grok-bot/near` on `main` as those files stood that day.

Mailbox. The reviewed source is this package file `grok-bot/near/mailbox/src/lib.rs`. Its sha256 is `33d6f0f6cd7cccf78daa0b954cd5dd8c5d24200586ded73c20ae2b8f2ff59ee8`. The local chrono commit `55017caf3093e66811d8d6643bb9352bdd92b688` is not on the public chrono-warp-drive repo, so that commit is not the pin. This contract is the vault. `ft_on_transfer` keeps 1 USDC and text of at most 280 characters. `withdraw_paid` pays the payee. `withdraw_surplus` sends a plain transfer's leftover to the payee and does not take an open job. `on_receipt` copies `checked_verdict` and `checked_citation`. The shop page says `Checked` only when `checked_verdict` is set. It does not say `Dynamo verified`. The line on that page names the receipt and the writer. `cargo test --lib` passed 20. The packed wasm `grok-bot/near/mailbox/foundry_mailbox.wasm` is a release build of this file. It contains `Checked.`, `withdraw_surplus`, and `This shop checks jobs`. It does not contain `Dynamo verified`.

Directory. `register` reads `get_card` and stores `judge` and `receipt`. A missing or unusable card falls back to `get_dynamo`, and those two fields stay blank. `refresh` reads `get_card` again and replaces that shop. `on_card`, `on_dynamo`, and `on_refresh` are `#[private]`. A failed promise returns before a store or a replace. The page says `Checks {receipt}. Writer {judge}.` when either account is stored, and `Deploy citation` when a citation is stored. It does not say `Dynamo verified`, and it does not say a shop did not ask Dynamo. `cargo test --lib` passed 4.

`register` still does not require an attached deposit. The directory account pays for the new row. That is the same shape as the copy reviewed on 2026-12-04. The [storage](https://docs.near.org/smart-contracts/security/storage) page covers it. This port does not change that.

No deploy and no transfer were part of this record.

## 2026-12-04 — receipt registry, mailbox, directory

Verdict: CLEAR for the three sources below. This verdict does not cover `grok-bot/near` on `main`. The mailbox and directory in this package still print `Dynamo verified`.

| Contract | Source reviewed | Commit |
| --- | --- | --- |
| Receipt registry | `near/registry/src/lib.rs` in chrono-warp-drive | `55017caf3093e66811d8d6643bb9352bdd92b688` on `arch1/near-receipt` |
| Mailbox | `near/mailbox/src/lib.rs` in that same tree | same commit |
| Directory | `grok-bot/near/directory/src/lib.rs` as reviewed that day | not the copy on `main` |

Registry. `store` requires the predecessor to be the writer, so a stranger and the rotator cannot store. `schedule_rotation` and `execute_rotation` require the rotator, so the writer cannot schedule. `execute_at` must be at least one hour ahead (`3_600_000_000_000` ns) and `execute_rotation` panics before that time. A stolen writer key can still store a consistent row until the rotator replaces it. The contract does not re-run the solar math. Covered by the access and operations items on the [security checklist](https://docs.near.org/smart-contracts/security/checklist).

Mailbox. `on_receipt` copies `checked_verdict` and `checked_citation` from the receipt row. The shop page says `Checked` only when `checked_verdict` is set, and only on that path. It does not say `Dynamo verified`. The directory line names the receipt and the writer. An empty deploy citation does not turn off `submit_result`. `web4_get` is a view and cannot call the registry while the page is drawn. Covered by the callback pages linked from the skill.

Directory, as reviewed. The card stores `judge` and `receipt`. `refresh` re-reads `get_card` and replaces that shop. A citation is labeled `Deploy citation`. The page does not say `Dynamo verified`, and it does not say a shop did not ask Dynamo.

No issue was filed. No deploy and no transfer were part of this record.
