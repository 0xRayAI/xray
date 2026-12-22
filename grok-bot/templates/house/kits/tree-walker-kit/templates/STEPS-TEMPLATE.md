# STEPS <short build id>-<branch>: <one-line name>

File name: `STEPS-<short build id>-<branch>.md`. A second attempt is `-2`. Never overwrite a record. Records are text only: labels, test ids, counts, build id, record ids. No screenshots (one on a failing node only, never committed), no personal data, no amounts of money.

Header, one line each:
- Build id: <full id> (short <8>). Read from: <footer>, <version file>, <header>. All agree: yes / no
- Test environment: <name only>
- Walker seat and start and end time in the owner's time zone
- Data: made-up or sample alias. No customer data.
- Controls never clicked (all must be 0): <list from the profile>
- Held items not opened: <ids>

## Line shapes

```
NODE <id> | prev <prevHash> | action <selector or role+name> | expected <state> (rule <R-x>) | observed <labels; test ids; counts; build=<short id>> | hash <nodeHash> | <PASS | FAIL: expected X, observed Y | NOT RUN: blocked by <node>>
LEAF <leaf id> | last <nodeHash of the last node on its path> | build <sha_or_tarball> | scenario <scenario_id> | leafHash <leaf.hash> | codeHash <leaf.codeHash> | <PASS | FAIL | NOT RUN | GAP: <one-line reason>>
RECEIPT <use case or card> | build <sha_or_tarball> | root <meta.root> | leaves <leafId>=<hash> ... | receipt <H> | <PASS | NOT ISSUED>
TRACE <rule R-x> -> <use case> -> <branches> | <covered | GAP>
```

## Hash rules
- `nodeHash` = first 12 hex of sha256 of the text `<prevHash>|<action>|<observed>`. The first node's prevHash is `000000000000`.
- The fields of a line are separated by " | ". Do not use that separator inside a field.
- Observed holds labels, test ids, counts, dates and states only.
- A leaf's hash is the hash of the last node of its path. Shared prefix nodes are written once; later leaves carry on from the node they branch at.
- Receipt = first 12 hex of sha256 of the leaf hashes in leaf-id order, joined with "|". It is issued (PASS) only when every LEAF line in the group is PASS on the pinned build. Otherwise write NOT ISSUED.
- Compute a hash with `node tools/tree-tool.mjs nodehash <prevHash> "<action>" "<observed>"`. Check a whole record with `node tools/tree-tool.mjs verify <file>`. The summary counts `issued` receipts and `historical` leaves. A `GAP` or "not revalidated" leaf with a `NOT ISSUED` receipt is history: it exits 0 and the summary says `not proof`. `verify --strict` exits 1 unless the receipt is `PASS` and every leaf is `PASS`.

### Bound, expiring receipts

`verify --tree <tree.json> [--repo <dir>]` binds every LEAF and RECEIPT to the tree: `leaf_id` must be a leaf in the tree, and `build`, `scenario`, `root`, `leafHash`, and (with `--repo`) `codeHash` must match. A missing or mismatched `leaf_id`, `build`, `scenario`, or `root` fails.

Stale receipts expire automatically: when verified with `--tree <tree.json> --repo <dir>`, `verify` fails with `STALE RECEIPT: leafHash expired` if the tree leaf changed, and with `STALE RECEIPT: codeHash expired` if any covered source file changed.

## Reads to write down for each node
- Selected state: the aria state or data state, plus the label.
- Counts: items, rows, marks.
- Server read-back: the field and value from the API, when the screen could be stale.
- Anything that appeared or reset on its own, and after how many seconds (or "nothing").

## On a mismatch
Stop at the first FAIL on a path. Mark every leaf below it NOT RUN with the reason "blocked by <node>". Move to the next branch that does not share the failed node. Then fill the differences table:

| # | Rule expects | Screen shows | Class guess for the reviewer (not final) |
|---|---|---|---|

An example record: `../example/STEPS-example.md`.
