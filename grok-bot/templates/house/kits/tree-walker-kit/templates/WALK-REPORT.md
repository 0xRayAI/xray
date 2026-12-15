# Walk report

Short and plain. One message per builder, with only that builder's leaves.

- **Build:** the id the test environment served (short form), the deploy it matches, the changes in it.
- **Tree root:** <root> (from `tree-tool.mjs check`).
- **Counts:** leaves walked, GREEN, RED, NOT RUN, GAP, skipped by class.
- **RED list:** each RED leaf: id, owner, rule and its source, expected, observed (counts, labels, test ids), record file. Mark each **known** (ready-red, has a card) or **NEW**. If the observed state differs from the known drift, that is new: report it.
- **Tree fixes:** leaves that looked wrong, what you changed, the fold id.
- **RULE-GAPs:** only the new ones. Do not repeat the whole list.
- **Receipt line** for each group of leaves, and the receipt hash. A receipt is NOT ISSUED while any leaf of the group is not PASS.
- **Not run, and why.**

Give each RED a card. Rerun only the subtree below a failed node after its fix is deployed, plus a small sample of leaves that were green.
