# Pre-Code Tree Preview (Track 2 Gate)

Complete and verify this single-view preview **before** writing product code on any Track 2 change (shared controllers, store chokepoints, API boundaries, 2+ UI flows, core rule math, multi-issue bundles, >1 product file or >5 product lines, or under-mapped surfaces).

```
Ref:        repo#N (or issue list)
Branch:     <branch> off <base sha>
Track:      Track 2 (Mandatory Pre-Code Tree-Preview Gate)
Tree check: node tools/tree-tool.mjs check <tree.json> --strict --repo <repo-root>
```

## 1. Proposed Merkle tree nodes and single owners

List every leaf being added or updated in `tree.json` before coding.

| Leaf ID | Choice / Rule ID | Action (add / update) | Expected state (citing rule) | Single code owner (`file:symbol`) | Coverage files |
|---|---|---|---|---|---|
| | | | | | |

## 2. Root cause -> central controller -> complete caller list

Map each root cause to **one** central controller and list **every** caller across all UI flows so no flow keeps a parallel copy of the decision.

| Root cause | Central controller (`file:symbol`) | UI flows / callers updated (all surfaces) | Duplicate logic removed |
|---|---|---|---|
| | | | |

## 3. Adjacent branch and root audit

Check sibling leaves, shared prefixes, state invalidation, reopen/reload persistence, and cross-surface sync that share this controller or state key.

| Adjacent leaf / branch | Shared state or prefix | Verified invariant (unchanged or updated) |
|---|---|---|
| | | |

## 4. Static SSOT and parity guardrail test plan

- **Static anti-duplicate guardrail:** test file + assertion that every UI flow calls the central controller (and fails if inline duplicate logic is re-introduced).
- **Targeted regression tests:** test file + red-on-base / green-on-head cases covering main, alternate, and exception paths.
- **Tree verification:** `tree-tool.mjs check <tree.json> --strict --repo <repo-root>` passes with 0 issues before implementation begins.
