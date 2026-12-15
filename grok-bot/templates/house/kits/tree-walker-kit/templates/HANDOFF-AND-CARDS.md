# Handoff header, cards in flight and owner map

## Handoff header (10 lines at most; chat repeats it word for word)

```
Scope:      product | harness-only (+N/-M, product lines P)
Ref:        repo#N, branch, base..head
Cause:      one line
Gates:      what ran + receipt path
Rerun:      affected rows or tests only
Next owner: seat + the ask (review, push, merge, walk)
```

A handoff missing a field goes back unread.

## Card

```
Card:       <tracker id> <title>
Owner:      <one builder>   Responsible: <seat>   Accountable: <seat>
Leaf:       <leaf ids> (build <short id>, record <STEPS file>)
Rule:       <R-x> <source, entry id>
Expected:   <one line>
Observed:   <one line>
State:      open | in review | merged | deployed | walked | closed   (<time>)
```

## Cards in flight

| # | Card | Owner | State and time | Source |
|---|---|---|---|---|
| 1 | <tracker id or "no id yet, <seat> files it"> <title> | <builder> | <state> | <where the coordinator learned it> |

Ask each owner for the tracker id of each open card and drop the closed ones. A card with no id is listed with who must file it.

## Owner map (`OWNERS`)

| Builder | Components | Notes |
|---|---|---|
| builder-a | T1 | |
| builder-b | T2 | |
| overflow-builder | (none) | used only when the others are out of capacity; never merges |

One builder per component. Out-of-fence work becomes a card to the other builder.
