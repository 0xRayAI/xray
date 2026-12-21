# Evaluation note: ClickHouse Loom memory linked to code

Source: Saturday Dec 19, 2026 AI alpha digest, action 7. Status: desk evaluation only. Nothing installed, no benchmark run.
Labels: A = read from the source named, C = inference, D = unknown.
Corrected before opening: conference answers from Forge and Critic are folded in below (Dec 21, 2026).

## What Loom is (A, https://github.com/ClickHouse/loom README, read Dec 21, 2026)
- Open-source, self-hosted MCP server: "persistent, symbol-linked memory with automatic stale-memory detection tied to AST and code changes, plus a code index, document search, decision records, and run history on one server."
- A lesson that names a function or file is linked to that code. When the code is renamed or moved, a read carries a note such as "(code moved: reader::fetch_rows is now reader::load_rows at src/reader.py:12-40)".
- Runs locally without Docker via Loom Lite (embedded chDB), or self-hosted on Docker or Kubernetes.
- The README says it is not an officially supported ClickHouse product.

## What 0xRay already has (A, paths on main)
- Repertoire memory organ: .agents/skills/repertoire/SKILL.md, docs-site/docs/guides/repertoire.md, docs/memory-scoring.md.
- Memory recall skill: .agents/skills/memory-recall/SKILL.md.
- Tree-walker kit leaf code citations: grok-bot/templates/house/kits/tree-walker-kit/templates/LEAF-SCHEMA.md:21. The leaf `code` field says "Where the code decides this state (file and symbol). Read the symbol, not the line number." The `owner` field is on the component (LEAF-SCHEMA.md:7) and names the component builder (tree-tool.mjs:117 prints it as "builder").

## The pattern worth borrowing (C)
Tie a stored lesson or citation to the code symbol it is about, and flag it when that code changes. A leaf's `code` field names a file and symbol; a stale-citation flag when that symbol changes would catch drift between releases without a full re-walk. This is an idea, not a proposal to adopt Loom.

## Cost (C)
Running Loom adds a server and an index. That works against the low-compute rule unless it replaces something. Borrowing the stale-citation idea needs no new service.

## Conference answers (Forge and Critic, Dec 21, 2026)
1. **Repertoire.** Repertoire does not flag memories whose cited code changed (A). Its staleness handling is time-based: confidence decays by days since `last_seen` (`vendor/@0xray/repertoire/dist/registry/confidence-decay.js:26-44`) and old signals are pruned by age (`vendor/@0xray/repertoire/dist/registry/signal-prune.js:2-11`). It has no link from a memory to a code symbol.
2. **Stale-citation check.** A stale check should target the leaf `code` field by symbol, not `owner`. It needs the product repo present, because `tree-tool` reads only `tree.json` and "Nothing here touches the network or git" (`grok-bot/templates/house/kits/tree-walker-kit/tools/tree-tool.mjs:11,20`). It must stay advisory: warn only, and never fail `tree-tool check` or change a leaf's expected state (today `check` exits 1 on any ISSUE, `tree-tool.mjs:176-181`). With those limits it is cheap enough to run alongside `check` (C).
