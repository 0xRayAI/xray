# Domain 2 Business Rules — Enforcement, Governance & Nucleus

Audited commit: `0xRayAI/xray` @ `2f1d687b2bcb07443720ce86d43ecbc2f9667c4b` (`origin/main`)  
Authoritative sources: `xray/codex.json` (v3.1.0, 70 terms), `grok-bot/OP-PROC.md`, `AGENTS.md`, `package.json`, and module interface contracts.  
Rules state what the system **must** do; they are never reverse-engineered from current bugs.

| Rule ID | Statement | Authoritative Source |
|---|---|---|
| **R-D2-01** | `CodexPolicyService` is the sole owner of reading/parsing `codex.json` across enforcement, governance, core, and MCPs; fallback term count is `70` (matching v3.1.0), and `xray/codex.json` and `.xray/codex.json` stay byte-identical. | `xray/codex.json` Term #10 (SSOT); `codex-policy.service.ts:61` |
| **R-D2-02** | Every rule registered in `RuleEnforcer` and `CodexLoader` matches `xray/codex.json` term numbers and never downgrades `zeroTolerance: true` / `blocking` terms (#29, #46, #47) to non-blocking severity. | `xray/codex.json` Terms #1–#70 |
| **R-D2-03** | Single owner per enforcement rule: no Codex term is enforced twice under two rule IDs with divergent logic (`RuleEnforcer` static rules vs `CodexLoader` `codex-N` vs `delegation-gate.ts`). | `xray/codex.json` Terms #10, #16; `OP-PROC.md` Strict duplicate-logic rule |
| **R-D2-04** | Constructing or importing `RuleEnforcer` does not trigger unguarded concurrent `LoaderOrchestrator.loadAllRules()` races; `validateOperation` awaits a single deduplicated initialization promise. | `xray/codex.json` Terms #7, #41 |
| **R-D2-05** | Every `RuleExecutor.isRuleApplicable` switch case matches a real registered rule ID, and an unexecuted rule whose dependencies failed is never added to `executedRules`. | `xray/codex.json` Terms #7, #49 |
| **R-D2-06** | Every registered validator terminates on all inputs (including trailing `//` comments without a newline, Term #8) and performs real validation (no always-pass simulation stubs, Terms #1/#2). | `xray/codex.json` Terms #1, #2, #8 |
| **R-D2-07** | `ROUTING_MAPPINGS` (`enforcer-tools.ts`), `ViolationFixer` skill routes, and `enforcer-tools.server.ts` reference only live MCP servers, never servers pruned in Phase 1 (`#1431`). | `xray/codex.json` Terms #25, #46; `xray#1431` |
| **R-D2-08** | `enforcer-tools.server.ts` delegates Codex term count to `CodexPolicyService` and never falls back to stale `60` (must be `70`). | `xray/codex.json` v3.1.0 (70 terms); `xray#1427` |
| **R-D2-09** | `mergeVotes` never turns all-abstain votes (zero approvals, zero rejects — e.g., unconfigured `localConferVote`) into `reject`; all-abstain yields `abstain` or `needs_revision`. | `governance-core.ts` contract; `local-confer.ts:11` |
| **R-D2-10** | Moral-override monotonicity: a `REJECT` from `Critical` moral tension or unanimous reject votes is never downgraded to `needs_revision` by a subsequent metamorphosis threshold check. | `governance-core.ts:73-79` Critical moral override rule |
| **R-D2-11** | Vote parsers (`parseVote`, `parseVoteFromText`) parse only the pre-`REASONING:` header, clamp confidence to `[0, 1]`, guard `NaN`, and share one `sanitizeGovernanceReasoning` helper. | `xray/codex.json` Terms #10, #29, #32 |
| **R-D2-12** | `GovernanceService.govern` enforces `options.timeoutMs` (not an unused `AbortController`) and clears every `setTimeout` timer on completion (`callInProcessSkillWithTimeout`). | `xray/codex.json` Terms #7, #28 |
| **R-D2-13** | `in-process-skill-registry.ts` accepts and forwards `context` matching MCP `analyze_proposal` args and preserves the 3-skill (`code-review`, `security-audit`, `researcher`) Railway closure. | `governance.server.ts` Railway HTTP contract |
| **R-D2-14** | `package.json` `exports` exposes every documented public subpath (`0xray/nucleus` and `0xray/nucleus/*` per `AGENTS.md:125`), and `src/nucleus/index.ts` preserves `kernel.ts` anti-goals (no eager 25-server import, no import-time side effects). | `AGENTS.md:125`; `src/nucleus/kernel.ts:25-28`; `package.json` |
| **R-D2-15** | `handleGovernRequest` forwards all `GovernOptions` (`timeoutMs`, `maxAbstentionThreshold`, `metamorphosisThreshold`, `requireExternalDynamo`), and `GovernHTTPAdapter.shutdown()` closes the listening `http.Server`. | `src/nucleus/kernel.ts:86-103`; `xray/codex.json` Term #32 |
| **R-D2-16** | `registerDefaultPlugins()` records every failed server name in `result.failed` instead of always returning `[]`, and does not silently swallow registration errors. | `src/nucleus/default-plugins.ts:55-58` |
| **R-D2-17** | `thin-dispatch.ts` `scoreAndRoute()` behavior matches its documented single-card non-researcher routing contract without import-time side effects. | `src/nucleus/thin-dispatch.ts:89-90` |
| **R-D2-18** | `confer.ts` requires explicit `Verdict:` / `DECISION:` lines, blocks fixture receipts outside tests, and `confer-host.ts` sanitizes `todoId` against path traversal before writing `.xray/state/confer-ask-<id>.json`. | `xray/codex.json` Terms #29, #59 |
| **R-D2-19** | `autonomy-kernel.ts` cites valid Codex terms `[59, 67, 68, 69]`, `synthesis-completion.ts` isolates non-blocking feedback after checkpoint clear, and plan/delegation/spawn helpers align with `delegation-gate.ts`. | `xray/codex.json` Terms #59, #67, #68, #69 |
| **R-D2-20** | `aside-worktree.ts` validates spawn `cwd` against active aside worktree, uses argv-safe `execFileSync('git', ...)`, and refuses to overwrite non-worktree directories. | `xray/codex.json` Terms #29, #35 |
