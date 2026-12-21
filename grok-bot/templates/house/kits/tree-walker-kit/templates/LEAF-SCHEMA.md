# Leaf schema and tree file shape

The tree is one JSON file, `tree.json`. It is the source of truth. Every report, owner map and open-gaps list is built from it by `tools/tree-tool.mjs`. A working example is `../example/tree.json`.

```
{ "meta": { "name", "base", "root", "folds": [] },
  "rules": { "R-1": "Plain-text rule statement" },
  "components": [ { "id", "name", "owner",
    "choices": [ { "id", "name", "kind", "rule", "ruleText",
      "usecases": { "main", "alt": [], "exc": [] },
      "options": [], "gaps": [],
      "leaves": [ { ...leaf } ] } ] } ] }
```

## A leaf, field by field

| Field | Meaning |
|---|---|
| id | Branch, choice code, number. Unique. For example `T1-AD-03`. |
| path | The click path, with shared prefixes in the profile's shorthand. |
| expected | The state the **rule** says must show. Start with "rule:" and name the source. May end with "Code today: ..." (what the code does, for information only; it is not the rule). |
| code | Where the code decides this state (file and symbol). Read the symbol, not the line number. |
| owner | Optional. Single authoritative code owner (e.g. `src/lib/controller.ts:decide`) verified on disk when `--repo` is passed. |
| coverage | Optional. `"covered"` (must have non-empty `coverageFiles`) or `"uncovered"` (must have no `coverageFiles`). |
| coverageFiles | Optional array of repo-relative test file paths covering this leaf; verified on disk when `--repo` is passed. |
| gap | Empty, or one of RULE-GAP (no rule, or only partly settled), CODE-DRIFT (code disagrees with the rule), UNWALKABLE, UNDECOMPOSED. |
| gapStatus | Why. The **first word** is read by the tool: OPEN, RULED, ANSWERED-TABLES, ANSWERED-DOC, NO-RULE, PENDING. Any other first word counts as OPEN. |
| reason | For UNWALKABLE: the one-line reason. |
| gate | `unit` when users cannot see the change; the unit test is the gate. |
| alias | The id of a leaf with the same state. |
| walk, walkWhy | Derived by the tool: the walk class and why. **This is the field the walker acts on.** Do not edit by hand. |
| hash | Derived: first 16 hex of sha256(choice ruleText, "|", path, "|", expected). Changes when the leaf changes. |

A choice also carries its `rule` id (single id like `R-1` or composite like `R-1+R-2`) and `ruleText` (the rule in plain words with its source). When a top-level `rules` map is present in `tree.json`, `check` verifies every rule id part exists in `rules`. The tool adds a hash to each choice and component, and a root to `meta`.

## Walk classes

Derived in this order; the first match wins.

| Class | When |
|---|---|
| alias | the leaf has an `alias` |
| blocked-undecomposed | gap is UNDECOMPOSED |
| unwalkable | gap is UNWALKABLE |
| unit-only | gate is `unit` |
| blocked-rule | gap is RULE-GAP and gapStatus starts with OPEN, PENDING or an unknown word |
| ready-doc | gap is RULE-GAP and gapStatus starts with ANSWERED-DOC |
| ready | gap is RULE-GAP with RULED, ANSWERED-TABLES or NO-RULE, or there is no gap |
| ready-red | gap is CODE-DRIFT |

GAP is a walk outcome, not a class: see KIT.md section 3.1.

## Checks the tool makes (`check`)
- Unique leaf ids; id, path and expected present.
- A known gap value; a RULE-GAP whose gapStatus starts with a known word.
- A leaf whose expected state starts with "ASK OWNER" must carry the RULE-GAP flag.
- An alias must name a leaf that exists.
- When top-level `rules` is present, every choice `rule` (including `R-A+R-B` composites) must resolve in `rules`.
- `coverage: "covered"` requires non-empty `coverageFiles`; `coverage: "uncovered"` forbids `coverageFiles`.
- With `--repo <dir>`, file paths in `owner`, `code`, and `coverageFiles` must exist on disk.
- `--strict` is accepted as an explicit CI compatibility flag (`check` already exits 1 on any issue); `--json` emits machine-readable `{ ok, root, leaves, counts, issues }`.

## Writing a good leaf
- One click path, one expected state. Names a rule.
- The expected state is what a user would see (labels, test ids, counts), never what the code happens to do.
- If you cannot name the rule, the leaf is a RULE-GAP. Do not write the expected state from the screen to fill the hole.
