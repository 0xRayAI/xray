# Tree-walker and coordinator kit (0xRay core, generic)

**Method name (working name, set here only): Rule-to-Receipt**

The method in one line: write the owner's rules down, turn every user path into a leaf of a hashed tree with its expected state, have a separate walker walk each leaf by hand and write a hash-chained text record, compare to the rule, route each failure to its single builder, and keep the tree current on every release.

The product is the **system under test** (SUT). This kit has no product names, accounts, addresses, amounts or customer data. Product facts live in a profile file you write for your product (section 12). Fill-in forms live in `templates/`. A small made-up example (a to-do app) lives in `example/`. A dependency-free tool lives in `tools/tree-tool.mjs`.

Status: draft for upstream. Extracted from a production fleet that ran this method on a real product, with the product data removed.

## 0. What this kit is for

A test suite proves the paths someone thought to script. It does not tell you whether the product follows its rules, and it cannot tell you which rules nobody wrote down. This kit does two jobs:

1. **Walker.** A checker who did not write the code walks the whole use-case tree on the test environment after each deploy and compares what the product shows with what the **rule** says it should show. The rule is the boss. The screen is only the thing being checked.
2. **Coordinator.** One seat keeps the tree and the rulings log current, batches the open rule questions for the owner, routes each fix to the one builder who owns that part of the product, and plans the next wave with the operator.

The two jobs may sit in one seat. The expected state always comes from the rule, never from the screen, so the walk stays a separate check even then. Where a fold of rulings into the tree needs a second pair of eyes, ask the reviewer.

### Why a Merkle tree: single-sourced Logic, State, and Proof

Ordinary unit tests, linters, and PR reviews only verify the paths someone remembered to script—they do not stop duplicate code, dispersed decision sites, between-step state drops, or unbacked coverage claims from accumulating over time. In our live 3-domain audit of `0xRayAI/xray` (`main` @ `2f1d687b`), a repo that already had hundreds of passing tests and CI, one Rule-to-Receipt Merkle pass uncovered **60 confirmed findings (0 false positives)** in under an hour: **30 P0 live runtime/security bugs**, **14 broken cross-step invariants**, dispersed duplicate logic (6 modules bypassing `CodexPolicyService`, 7 double-enforced Codex terms, 3 OpenClaw hook adapters), and **0 of 131 leaves** backed by a real e2e proof.

The Merkle tree is the definitive way to keep **three things single-sourced in one verifiable structure**:
1. **Logic** — every business rule (`RULES.md`), Cockburn use case (main + alternate + exception), and expected state citing its rule, with one named owner per decision.
2. **State** — cross-step `invariants[]` declaring what state must survive each shared transition (`carries`), *every* code site that runs it (`sites[]` as `file:line#symbol`), and every failure, empty, restore, and zero-item/zero-value edge (`edges[]`), hashed directly into `meta.root`.
3. **Proof** — machine-checked evidence (`tree-tool.mjs check --repo <dir> --rules RULES.md` and `verify --tree <tree.json> --repo <dir>`) that rejects pointers past EOF, non-existent symbols, missing rule IDs, stale leaf counts, unit tests masquerading as e2e coverage, missing `testFile::testName` bindings, and stale walk receipts (`leafHash` / `codeHash` expire automatically the moment a rule or covered source file changes).

Reading order for a seat that is new to this: this file, `templates/LEAF-SCHEMA.md`, `templates/STEPS-TEMPLATE.md`, then `example/`. Keep `templates/RULINGS-LOG.md` and `templates/RULE-QUESTIONS.md` open while you work.

## 1. Words and seats

Role words, not names. A fleet maps its own seat names onto these in its role map.

| Role | Does | Never does |
|---|---|---|
| **Owner** | The one human whose words are rules. Decides money, anything public, credentials and every rule. | Is not asked what the rules already answer. |
| **Coordinator** | Keeps the tree and the rulings log, batches rule questions, routes cards, plans waves with the operator, accepts or rejects walk receipts. | Reviews, merges, deploys, pushes, fixes product code. |
| **Walker** | Walks the tree on the test environment, writes the STEPS records and the walk report. May be the coordinator's seat. | Writes the product code it walks. Decides a rule. |
| **Reviewer** | Strict review of each change at its pinned head. Checks the builder's leaf record against the cited rule before a walk that gates a card. | Coordinates, rules, routes cards, edits the tree. |
| **Operator** | Merges every change, deploys to the test environment, walks each change's own leaf and writes a wave receipt. | Decides what a rule says. |
| **Builder** | Fixes code for the components it owns. Walks only the leaf it changed, red on the old build then green on its own. | Edits another builder's component. |

One builder owns each component. A finding always goes to that owner, never to whoever is free.

## 2. The eight points

The domain chain is rule, use case, Merkle tree, expected state, handwalk, compare. Numbered as eight points: points 2 to 7 are the six links of the chain. Point 1 comes first and point 8 comes last.

| # | Point | In one line |
|---|---|---|
| 1 | Seek to understand | Know why the system should behave this way before you judge it. |
| 2 | Rule | The governing business rule, with its named source. |
| 3 | Use case | The user's goal: main path, alternate paths, exception paths. |
| 4 | Tree | Each path is a branch; shared steps are walked once. |
| 5 | Expected state | What the rule says must show after each click, written before the walk. |
| 6 | Handwalk | Walk it headless, node by node, writing a text record with hashes. |
| 7 | Compare and trace | Expected not equal to observed is a finding tied to a rule. |
| 8 | Record and report | Receipt, report, owner cards. Rerun only what changed. |

### 2.1 Seek to understand
Before any verdict: read the rule, the use case and what already exists (the owner function, the rule tables, the owner's rulings, earlier walks) until you can say **why** the system should behave that way. Do not start from what the screen does today. If another seat disagrees with you, understand its reading against the rule first, and answer with the why and the exact source, never a bare no. If you still cannot explain the why, it is a RULE-GAP for the owner. Do not guess.

### 2.2 Rule
Sources, in order:
1. The owner's rulings, newest first (the rulings log, section 4).
2. The business-rules tables (section 4.3).
3. The house rules.
4. A ticket.

The current UI, the code and old tests are **never** a rule source. A design document the owner has not accepted is not a rule either; leaves that rest only on one are class `ready-doc`. When two sources disagree, stop and settle it by the owner's newest words. If those do not settle it, it is a RULE-GAP question. Do not choose.

### 2.3 Use case
Each choice in the tree carries its use case in Cockburn's shape: a main success path, alternate paths and exception paths. If a user can take a path the tree does not have, report it as a **branch with no rule** (a GAP in the tree) and add the leaf in the next fold.

### 2.4 Tree
Each path is a branch. Steps that paths share are one shared prefix, walked once. The tree is the click-by-click script. See section 3.

### 2.5 Expected state
Read the expected state of every node before you walk. It comes from the rule. Each leaf's expected state names its rule. If an expected state looks copied from the UI, or contradicts a newer ruling, do not walk it: fix the tree first (section 9.3), then walk.

### 2.6 Handwalk
The lean walk gate, section 5.

### 2.7 Compare and trace
Section 6.

### 2.8 Record and report
Section 7.

## 3. The tree

```
component  ->  choice (a control, a group of controls, or a rule)  ->  leaf (one click path plus its expected state)
```

- **Component:** one area of the product with one builder who owns it.
- **Choice:** one decision point with its rule, its options and its use cases.
- **Leaf:** the thing you walk. Fields and the full schema: `templates/LEAF-SCHEMA.md`.

### 3.1 Walk classes (what to do with each leaf)
| Class | Meaning | The walker |
|---|---|---|
| ready | The rule is present, the expected state is set, the setup is buildable. | Walks it. |
| ready-red | As ready, but the product does not meet the rule yet (a known drift). | Walks it **once**, records RED, does not walk it again until the owner of the fix says it is merged and deployed. |
| ready-doc | Walkable, but the rule is only a design doc or checklist the owner has not accepted. | Walks it and records. A mismatch is a "doc rule" finding and goes in the next batch of rule questions. |
| blocked-rule | An open RULE-GAP: no rule. | Does not walk it. Lists it. The owner answers. |
| unwalkable | Needs an irreversible click, a held feature, or a setup the test environment cannot build. | Does not walk it. The reason is on the leaf. |
| unit-only | Users cannot see the change. | No walk. The unit test going red then green is the gate. |
| blocked-undecomposed | A component not yet broken into leaves. | Does not walk it. |
| alias | Same state as another leaf. | Walks it there. |

**GAP** is not a class. It is a walk outcome: a leaf marked ready whose setup the test environment cannot build (for example no past-dated record, or a back end that refuses the setup). Record GAP with one line of reason and move on. Do not retry the build; the unit test going red then green is the gate.

The tool derives the class from the leaf's `gap`, `gapStatus`, `gate` and `alias` fields. The first word of `gapStatus` matters: only OPEN, RULED, ANSWERED-TABLES, ANSWERED-DOC, NO-RULE and PENDING are known, and any other first word counts as OPEN. A status that began with a new word once pushed seven settled leaves back into OPEN. Start with RULED.

### 3.2 The Merkle build
`leaf hash = first 16 hex of sha256(rule text | path | expected)`. A choice hashes its leaf hashes in id order, a component hashes its choice hashes, and the tree root hashes its component hashes. A change to one leaf changes only the hashes above it, so two versions of the tree can be compared by root first and by leaf only where the roots differ (`tree-tool.mjs diff`). A leaf hash changes whenever its rule text, its path or its expected state changes. That is how a stale walk record is spotted: its leaf hash no longer matches the tree.

### 3.3 Path shorthand
Write shared prefixes once, with short codes defined in the profile: `F` for a fresh start, a named prefix for "set up with sample X up to step Y". Keep the shorthand list in the tree file, not in people's heads.

## 4. Rules and the rulings log

### 4.1 Only the owner's own words are a ruling
- Copy the words exactly, typos included, in quotes, with the day and the time in the owner's time zone.
- **An agent's relay is not a ruling until you check it.** Open the relaying agent's chat and read what the owner wrote. A relay once said the owner had confirmed something; the owner answered "wait no", and the ruling was retracted. Keep both entries so the history is visible.
- A question mark from the owner is a question, not a yes.
- **The UI is never a rule source.** Neither is the code, an old test, or a design document nobody has accepted.
- A ruling that is retracted is struck and kept, with the time it was retracted.
- "Do not revert, fix forward" and other process rulings go in the same log.

### 4.2 Entry shape
A bullet that starts with the time and the owner, then the words in quotes, then where they were said and how they were verified, then the leaves they move. Form: `templates/RULINGS-LOG.md`. Words first, tree second: log the ruling before you fold it.

### 4.3 Business-rules table
A table of every rule the tree uses, one row each, so a walker can look a rule up without reading the log.

| Rule id | Rule (plain words) | Source | Entry | Status | Leaves |
|---|---|---|---|---|---|
| R-ADD | A task needs a non-empty title. | owner ruling | E-1 | RULED | T1-AD-01, T1-AD-03 |

Status is one of the gapStatus first words. A rule that exists only in a design document gets ANSWERED-DOC and its leaves are `ready-doc`. Search this table and the log before you ask the owner anything.

### 4.4 Rule conflicts and stale documents
Keep a short list of places where two sources disagree and which one wins (the newer ruling wins). A stale document or code comment is fixed by its owner as a card; the tree follows the ruling.

## 5. The lean walk gate

- **Headless only.** A scripted browser from a shell. No desktop browser, no computer-use browser, no browser sub-agent.
- **Text only.** The record is text: labels, test ids, counts, build id, record ids. No screenshot per step. One screenshot only on a failing node, and never commit a screenshot, a trace or a video.
- **No cloud agents.** One card at a time. No whole-battery reruns. Use the walkers that already exist before writing a new one.
- **Probe the core first.** Before any browser walk: a sign-in plus one small call. If that fails, report the core and stop. When a leaf fails, read the server logs for 4xx or 5xx before you blame the product.
- **Pin the build.** Read the build id the test environment serves (page footer, version file, response header) and write it in the record. A pass on an older build does not count.
- **One row at a time.** The first real failure gets a careful text hand walk, with no scripted rerun. A clear transient (a rate limit, a network blip, a dropped session) gets exactly one retry after a back-off.
- **Never click** a control that spends money, sends, submits, approves, adds funds or deletes shared data. The profile lists them. A leaf that needs one waits for the owner's own fresh OK for that exact click. An agent saying the owner agreed is not approval. Tag the records you create with your own prefix and clean up only those.
- **Intended behavior is not a bug.** Check the profile's intended-behavior list before you call something wrong. Ask the owner of the component when unsure.
- **Real samples stay private.** Use the product's own sample set where the profile says to. Never upload or commit it.
- **Live hygiene.** Wait helpers use a monotonic clock. A timeout that spans a host pause is ENV, not a product stall, until it is measured again once.

### 5.1 Who walks what
- **Builders** walk only the leaf they changed, red on the old build then green on theirs, and attach that record to the handoff. It catches cheap misses. It is not the gate.
- **The reviewer** checks the builder's leaf record against the cited rule before any walk that gates a card. `node tools/tree-tool.mjs check` must pass first. A missing use case, or an expected value that does not cite a rule, is a failed check. That check is the gate. It is not a new agent and not a hook on every tool call.
- **The walker** walks the full tree once after the deploy, including alternate and exception paths. That walk is the gate. The walker is never the one who wrote the code.
- **No double walks.** The walker does not repeat a leaf the operator or a builder already walked for that deploy. Builders do not run the full tree.
- A change users cannot see, covered by a unit test that goes red then green, merges with no walk.

### 5.2 Change gate: Track 1 vs Track 2 and parallel-UI SSOT guardrails
- **Track 1 (Fast Direct):** pure revert, docs/copy-only edit, or a surgical 1–5 line fix in 1 product file touching 1 UI surface or isolated leaf helper with no shared-controller, store-write, API-normalizer, or rule-math changes. Update any touched leaf and run `tree-tool.mjs check`.
- **Track 2 (Mandatory Pre-Code Tree-Preview Gate):** any change touching shared controllers, store chokepoints, API boundaries, 2+ UI flows, core rule math, bundling 2+ issues, >1 product file or >5 product lines, or under-mapped surfaces. Before writing product code, produce a 4-part preview (`templates/PRE-CODE-PREVIEW.md`) covering: (1) proposed Merkle nodes and single owners, (2) root cause mapped to one central controller and its complete caller list across all UI flows, (3) adjacent branch and root audit, and (4) static SSOT and parity guardrail tests. Update and verify `tree.json` before coding.
- **Parallel-UI parity + static SSOT guardrails:** when a rule governs 2+ UI flows (for example chat, guided flow, setup chips, sidebar, or reopen), bind the Merkle leaf to one central controller and add a static guardrail test that fails if any UI flow re-implements the decision inline.

## 6. Compare and trace

1. **Stop at the first mismatch on a path.** Do not click on from a broken node. Write the FAIL line (expected X, observed Y), cite the rule, and mark every leaf below that node NOT RUN with the reason "blocked by <node>".
2. Move on to the next branch that does not share the failed node.
3. **Decide app or test, against the rule (not against the screen):**
   - The product breaks the rule: a finding for the component owner. You do not fix it.
   - The tree's expected state is wrong, stale or conflicts with a newer ruling: a tree fix. You make it (section 9.3) and say so in the report.
   - Your own walk script was stale (a text hand walk passes where the script fails): fix your script. It is not a finding.
   - Intended behavior: close it and say why.
4. **Trace:** one TRACE line for each rule touched: rule to use case to branches, covered or GAP. A rule with no branch, or a branch with no rule, is a gap in the tree.
5. **Do not hold a known failure.** When a leaf fails mid-walk and the core probe is clean, route it to its owner right away while the rest of the walk keeps going.
6. **Two lanes.** A fix with no product lines (only tests, specs or the walk harness) is the harness lane: the walker may patch a simple harness snag in stream, retest, and route it to the reviewer for one pinned review. Anything with a product line takes the full strict path.

### 6.1 The STEPS record
One numbered line per node, each holding a hash of the line before it, so no line can be changed later without breaking the chain. Shape, hash rule and the receipt: `templates/STEPS-TEMPLATE.md`. `tree-tool.mjs verify` checks a record.

## 7. Record and report

After a walk write one short report (`templates/WALK-REPORT.md`): the build id and the changes in it, counts per class, the RED list (each marked known with its card, or NEW), tree fixes you made, the new RULE-GAPs, the receipt line and hash for each group of leaves, and what you did not run and why. Send one message per builder with only that builder's leaves, and log each send as its own line. Give each RED a card.

### 7.1 Rerun only what changed
After a fix is merged and deployed, rerun **only the subtree below the failed node**, plus a small sample of leaves that were green on that build. Do not rerun the whole tree to prove a known fix. A receipt is issued only when every leaf of its group is PASS on the pinned build.

### 7.2 Done proof for a ticket
A ticket is marked Done only with all four: the merged commit, the reviewer's strict PASS at that head, the walker's record with its receipt hash (every leaf PASS on the pinned build), and the build id the walk ran on.

## 8. Coordinator duties

| Duty | Owner |
|---|---|
| Keep the tree current (fold rulings, refresh after a wave) | Coordinator |
| Log the owner's rulings word for word; batch rule questions | Coordinator |
| Route drift and fix cards to the component owner; track cards in flight | Coordinator |
| Plan the next wave with the operator; keep the carry-over list | Coordinator |
| Full-tree walk after each deploy (the gate for user-visible changes) | Walker |
| Single authoritative deep review at pinned head (full tests + adversarial caller/edge-case audit + strict tree check before `APPROVE`; never race a background PR watch) | Reviewer |
| Merge every change, deploy to the test environment, walk each change's own leaf | Operator |
| Code fixes | The builder who owns the component |
| Money, anything public, credentials, rules | Owner |

### 8.1 Owner routing
- A drift or fix card goes to **the component owner**, never to whoever is free. One builder per component.
- **Fix forward. Never revert.** A red leaf gets a follow-up change from its owner and the rest of the wave stays. (An owner may rule otherwise; this is the default.)
- **Out-of-fence work is a card to its owner.** If the fix touches another component, the card names that owner and the leaf. Do not make a builder edit another builder's area.
- A card has a tracker id (or a URL), a title, the owner, who is responsible and who is accountable, and a state. A named bug with no tracker id is not finished work.
- Keep the owner map in one file (`OWNERS`), built from the tree. Overflow builders are named there, with the rule for when they are used.
- Send each card as its own message and log it as its own line.

### 8.2 The handoff header
Every handoff, card and change description starts with this header (10 lines at most), and chat repeats it word for word. A seat that compacts resumes from the header, not from chat memory. A handoff missing a field goes back unread. Form: `templates/HANDOFF-AND-CARDS.md`.

```
Scope:      product | harness-only (+N/-M, product lines P)
Ref:        repo#N, branch, base..head
Cause:      one line
Gates:      what ran + receipt path
Rerun:      affected rows or tests only
Next owner: seat + the ask (review, push, merge, walk)
```

### 8.3 Cards in flight
Keep one table: card, owner, state with a time, source. Ask each owner for the tracker id of each open card, and drop any that are closed. A card nobody can number is still listed, with "no id yet" and who must file it.

## 9. Waves, receipts and keeping the tree current

### 9.1 The wave flow
1. **Builders hand off with the header.** A handoff without it goes back unread.
2. **The reviewer does a strict review per change at its pinned head**, including any controller or architecture gate the profile names. The coordinator only reads the verdict.
3. **The operator merges the wave together,** deploys once to the test environment, walks each change's own leaf in one batch, and writes a wave receipt.
4. **The coordinator accepts or rejects the receipt.** Read it against the leaves. A GAP is accepted only with a reason the environment cannot build the setup. A red goes to its owner as a fix-forward card.
5. **Then the walker walks the full tree,** once per deploy, on the pinned build, skipping leaves the operator already walked for that deploy.
6. **GAP handling:** record the reason and move on; do not try to build the setup.
7. **Every irreversible click needs a fresh OK from the owner** for that exact click.
8. **The sweep for the next wave:** collect the cards that are ready, tell the operator the list and the order. Hold a wave only on a named blocker.
9. **Clean-baseline rollback and reverted-leaf diff:** if a wave must be rolled back before re-bundling, revert cleanly to the last verified baseline first, then run `node tools/tree-tool.mjs diff` between the reverted tree and the baseline so previously merged rule fixes, leaf owners, and coverage metadata are carried forward rather than silently dropped (`templates/RELEASE-SYNC.md`).

### 9.2 The release sync
The tree goes stale on the first release nobody told the coordinator about. So make the sync a rule, not a habit:
- **Operator to coordinator, on every merge:** one handoff line (header form) naming the change, the merged head, the components and leaves it touches, and whether it needs a walk. This wakes the coordinator. A timed check that burns compute is not needed.
- **Reviewer to coordinator, on every verdict:** the PASS or FIX line, with the tree leaves the change touches. A FIX names the fix and its owner.
- **Coordinator folds both into the tree** (sections 9.3 and 9.4) and reruns what changed. A change with no leaf touched still gets a one-line note.

Form: `templates/RELEASE-SYNC.md`. Agree the sync with the operator and the reviewer in the first week, in writing, in the role map.

### 9.3 Fold a ruling into the tree
1. **Back up first.** The tool writes a snapshot before it writes the tree.
2. **Log the words** in the rulings log. Words first, tree second.
3. **Write a fold file** (`example/fold-E-4.json`): the entry id, then operations: `set` fields on a leaf, `add-leaf` to a choice, `note` on a choice.
   - A ruling the product already meets: no gap, gapStatus starting RULED, then the words and the time.
   - A ruling the product breaks: gap CODE-DRIFT, gapStatus RULED, so the leaf is ready-red, plus the builder's card.
   - Write the rule in the leaf's expected state ("rule: ..." then "Code at <head>: ..."). Never copy it from the screen.
4. **Run** `node tools/tree-tool.mjs fold tree.json fold.json` to see the effect, then again with `--write`. The same fold id cannot be applied twice.
5. **Check:** leaf counts per class, the open RULE-GAP count, that the leaves you meant to move did move (`diff` against the snapshot), then the hygiene scan (section 10).
6. **Rebuild the generated files** (the report, the owner map, the open-gaps list) with `report`.
7. **Update the packet** if a rule changed: the rules table and the counts.
8. **Tell the walker** which leaves moved. Add one note line: time, ruling, leaves, snapshot path.

### 9.4 Refresh the tree to a new head after a wave
1. The operator names the merged changes and the new head. Confirm the head from the source host (a read), not from chat.
2. Make a fresh scratch clone at that head (never a working tree, never change git config) and snapshot the tree.
3. Re-run the handler inventory (every control the code wires up) and compare the count with the last run. A new control needs a new leaf.
4. Read each change's diff against the leaves it touches. A leaf the change fixes goes green (drift cleared); a rule the change moves gets its expected text rewritten; a new control gets a new leaf. A unit-only change gets a note and no leaf change.
5. Write a fold file for the wave, run it, rebuild the reports.
6. Edit the lines in your builders that carry the old head (titles, "what changed" sections) before you run them, or the output still names the old head.
7. Add a "refreshed at <head>" section to the questions file and a status row for each card in the drift-cards file, **by hand**: those files are rebuilt from base text, and a rebuild drops hand-written sections.
8. Hand the outputs and a patch to the operator (section 10). Note the head, the counts per class and what changed.

## 10. Hygiene, patches and what you do not do

**Hygiene on everything you write down** (packet, tree, notes, cards): no credentials, no personal emails, no street addresses, no amounts of money, no customer data, no real record ids from a live system. Before you finish a file, scan it. A scan that must print nothing beats a promise.

**Getting the change into the repository.** The coordinator does not push and does not merge. Make a branch in a scratch clone, commit as the identity the repository's own recent app commits use, set on the command line only (never change git config), and write `git format-patch` output next to the packet. The operator pushes it as is. A docs-only change still gets the reviewer's strict review at its pinned head.

**The coordinator does not:** review changes, merge, deploy, push, fix product code or tests, launch cloud agents, take screenshots as records, post anything public, click an irreversible control, decide a rule, or revert.

**Generator scripts live on one box.** Commit the tree tool and the fold files, without the snapshots, so a replaced box does not lose them.

## 11. When to message the owner

Only for: a blocker, an ownership change, money, anything public, credentials, a result the owner is waiting on, or a question the owner asked. One short message in plain words (the friend test: would a friend who does not work here understand it?). Batch rule questions into one message. Do not send status updates, thank-yous, or what the rules already answer. Tell the owner in the chat the owner is already in.

## 12. Setting the kit up for a product

Write one profile file, `profiles/<product>.md` (start from `templates/PROFILE-TEMPLATE.md`), with:
1. The test environment and how to read its build id. Never a production host.
2. The controls that are never clicked, and the one row where the owner may allow one.
3. The sample set and where it lives (never committed).
4. The intended-behavior list.
5. The path shorthand codes.
6. The component list with one builder each, the overflow builders, and the role map from role words to seat names.
7. Where records live in the repository (for example `e2e/hand-walk/records/`), as text only.
8. The architecture or controller gate the reviewer applies, if any.
9. The tracker and how a card is numbered.

Then: build the tree from the rules (components, choices, leaves), run `check --write`, list the RULE-GAPs with `report`, send the owner one batch of real questions (section 12.1), and walk the ready leaves.

### 12.1 Batching rule questions
- **Ask only real choices.** A question that asks the owner to approve what the product already does is not a question. **As built is the rule unless the owner objects.** Record it as such and tell the owner once; do not ask.
- Check every question against the owner's latest rulings before sending. A stale question is worse than none.
- Shape: one question, answerable yes or no or in a phrase, the leaves it closes, why now. Number them. Twelve good questions beat thirty small ones. Form: `templates/RULE-QUESTIONS.md`.
- Send a batch only when it is worth the owner's time. The owner's answers go in the same file, struck through, with the owner's words, and then into the rulings log and the tree.
- Open code drift is a card for the builder, not a question.
- A word the owner uses for a question ("the retention one") can mean two things. Confirm which one before you log it.

## 13. What to check before you call it done

- The tree passes `check --repo <dir> --rules RULES.md` with no issue, its `meta.leafCount` matches actual leaves, all cross-step `invariants[]` list every code site and zero-item/failure edge, and its root is written in the report.
- Every open RULE-GAP is in a batch or has a reason it is not.
- Every RED has a card with an owner and a tracker id.
- Every walk record that proves the current build passes `verify --strict --tree <tree.json> --repo <dir>` (binding `leaf_id`, `build`, `scenario`, `root`, `leafHash`, and live `codeHash` so stale claims expire automatically). A `NOT ISSUED` receipt or a `GAP` leaf is history. It is not that proof.
- Nothing in the packet breaks section 10.
