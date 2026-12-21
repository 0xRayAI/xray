# Release sync

Goal: the tree is updated on every release without a timed check. The coordinator is woken by the handoffs below.

## Operator to coordinator, on every merge

```
Scope:      product | harness-only
Ref:        repo#N, merged head <short sha>, deployed build <short id> (or "not yet deployed")
Cause:      one line: what changed for a user
Leaves:     <leaf ids touched, or "none: not user-visible">
Rerun:      <leaf ids the walker should walk, or "none">
Next owner: coordinator (fold and walk)
```

Unit-only changes still get the line, with Leaves: none.

## Reviewer to coordinator, on every verdict

```
Ref:        repo#N at <pinned head>
Verdict:    PASS | FIX
Leaves:     <leaf ids touched>
Fix:        <FIX only: the one fix and its owner>
```

After a re-check only an original unfixed blocker can be FIX. A new finding is PASS plus a follow-up card.

## Coordinator, on each line
1. Add or update the card in the cards-in-flight table.
2. If a leaf's rule or path changed: write a fold file, run `fold`, run `diff` against the snapshot, rebuild the reports.
3. Mark the leaves in Rerun for the next walk. Skip any leaf the operator already walked for that deploy.
4. Add one note line: time, change, leaves, tree root before and after.

## Agree it once
Write the sync into the role map. If a seat stops sending lines, ask it once; do not poll.

## Clean-baseline rollback and reverted-leaf diff

When a wave must be rolled back before re-bundling:
1. Revert cleanly to the last verified baseline commit first (no partial hand-edits on top of a broken wave).
2. Run `node tools/tree-tool.mjs diff <pre-revert-tree.json> <baseline-tree.json>` to list every leaf added, changed, or removed by the revert.
3. Carry forward any independently verified rule fixes, single code owners, and coverage metadata into the new Track 2 preview (`PRE-CODE-PREVIEW.md`) before re-bundling so merged fixes are never silently dropped.
4. Re-run `node tools/tree-tool.mjs check <tree.json> --strict --repo <repo-root>` and confirm 0 issues before opening the replacement bundle PR.
