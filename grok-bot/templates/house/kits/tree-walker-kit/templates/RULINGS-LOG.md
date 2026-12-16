# Rulings log

Only the owner's own words are a ruling. Newest entries at the bottom of each day. Entry ids are never reused. A retracted entry is struck through and kept.

## Entry shape

```
- E-<n> <day> <time> <zone>, owner: "<the owner's words, exact, typos included>"
  Said in: <chat or place>. Verified: <read in the owner's own chat | relayed by <seat>, NOT YET CHECKED>.
  Moves: <leaf ids> (fold file <id>) . Rule: <R-x>.
```

## Rules for this file
1. Copy the words exactly. Do not tidy them.
2. A relay is not a ruling. Mark it "NOT YET CHECKED" until you have read the owner's own message. Do not fold it into the tree until then.
3. A question mark from the owner is a question, not a yes.
4. If the owner retracts or changes a ruling, add a new entry; strike the old one with the time of the retraction. Keep both.
5. The UI, the code, an old test and an unaccepted design document are never an entry.
6. A process ruling ("fix forward, do not revert") is an entry too, with no leaves.
7. When the owner answers a batch, copy each answer into the question file too (struck, with the words), then log it here, then fold it.

## Example

```
- E-1 day one 09:12, owner: "a task needs a title"
  Said in: the owner's chat with the coordinator. Verified: read in the owner's own chat.
  Moves: T1-AD-03, T1-AD-04 (fold file E-1) . Rule: R-ADD.
```
