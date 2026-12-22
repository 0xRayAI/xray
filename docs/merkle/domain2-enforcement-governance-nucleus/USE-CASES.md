# Domain 2 Cockburn Use Cases — Enforcement, Governance & Nucleus

Audited commit: `0xRayAI/xray` @ `2f1d687b`

## Component C-D2-01 — Enforcement Facade, Executor & Rule Hierarchy
- **UC-D2-01 (RuleEnforcer Initialization & Async Rule Loading)**
  - *Main*: Caller instantiates `RuleEnforcer` and invokes `validateOperation('write', ctx)`; async loaders run once and register rules cleanly.
  - *Alt/Exc*: Concurrent `validateOperation()` during background `loadAsyncRules()` shares one in-flight promise; module import does not fire duplicate disk reads.
- **UC-D2-02 (Rule Metadata & Severity Fidelity)**
  - *Main*: Static rules in `RuleEnforcer.initializeRules()` map accurately to `xray/codex.json` term numbers and severities.
  - *Alt/Exc*: Zero-tolerance / blocking Codex terms (#29, #46, #47) remain `blocking` instead of being downgraded to `error`.
- **UC-D2-03 (RuleExecutor Applicability & Dependency Ordering)**
  - *Main*: `RuleExecutor.execute()` filters rules by `isRuleApplicable`, sorts topologically via `RuleHierarchy`, and runs each validator with timeout.
  - *Alt/Exc*: Unsatisfied dependencies skip the dependent rule WITHOUT marking it in `executedRules`; every `isRuleApplicable` case matches a registered rule ID.
- **UC-D2-04 (ViolationFixer Delegation)**
  - *Main*: `ViolationFixer.fixViolations()` routes each violation to an active agent/skill pair.
  - *Alt/Exc*: Unknown or pruned skills are never routed; missing skill returns structured failure.

## Component C-D2-02 — Enforcement Loaders & Validators
- **UC-D2-05 (CodexLoader Policy Acquisition & Deduplication)**
  - *Main*: `CodexLoader` loads Codex terms via `CodexPolicyService` SSOT and skips terms already owned by a canonical validator.
  - *Alt/Exc*: Missing `codex.json` falls back cleanly; no Codex term (#3, #7, #8, #11, #29, #46, #47) executes twice under two rule IDs.
- **UC-D2-06 (CodexLoader Term #12 Nesting & String Scanner)**
  - *Main*: Term #12 validator scans code for nesting depth > 5, skipping comments and string literals.
  - *Alt/Exc*: Trailing `//` comment without newline terminates cleanly (no infinite loop); mixed quotes and escaped quotes do not corrupt `inString`.
- **UC-D2-07 (Validator Completeness & Non-Stub Enforcement)**
  - *Main*: Every validator in `ValidatorRegistry` performs real checks and can return `passed: false` on violations.
  - *Alt/Exc*: Simulation stubs (`NoDuplicateCodeValidator`) or empty no-op term blocks (Terms #2, #38) are either implemented or removed.

## Component C-D2-03 — Enforcer Tools & Enforcer MCP Surface
- **UC-D2-08 (Enforcer Task Routing Mappings)**
  - *Main*: `getTaskRoutingRecommendation()` maps task keywords to live MCP skills/agents.
  - *Alt/Exc*: Pruned Phase 1 servers (`auto-format`, `framework-compliance-audit`, `boot-orchestrator`, `model-health-check`, `performance-analysis`, `processor-pipeline`, `security-scan`, `state-manager`) are absent from `ROUTING_MAPPINGS`.
- **UC-D2-09 (Enforcer MCP Server Term Count & Tool Execution)**
  - *Main*: `enforcer-tools.server.ts` reports Codex term count from `CodexPolicyService`.
  - *Alt/Exc*: If `CodexPolicyService` throws, fallback returns `70` (never stale `60`).

## Component C-D2-04 — Codex Policy SSOT & Governance Decision Engine
- **UC-D2-10 (CodexPolicyService SSOT & Single Reader)**
  - *Main*: All modules query `CodexPolicyService.getCurrentCodex()` / `getTermCount()`, cached by file identity (`mtimeNs:size`).
  - *Alt/Exc*: `xray/codex.json` and `.xray/codex.json` match; fallback reports consistent term count; no core/enforcement/plugin module bypasses SSOT with its own `codex.json` reader.
- **UC-D2-11 (Governance Vote Merging & Moral Override)**
  - *Main*: `mergeVotes()` aggregates weighted skill + Dynamo votes; `applyDecisionMatrix()` applies Trinitarium moral overlay; metamorphosis threshold gates metamorphosis proposals.
  - *Alt/Exc*: All-abstain votes return `abstain`/`needs_revision` (never `reject`); a `Critical` moral `REJECT` is never downgraded to `needs_revision` by metamorphosis score.
- **UC-D2-12 (Vote Text Parsing, Sanitization & Timeouts)**
  - *Main*: `GovernanceService` invokes skills (in-process on Railway/Vercel or MCP locally), parses header-only votes with clamped `[0, 1]` confidence, and enforces `options.timeoutMs`.
  - *Alt/Exc*: Malformed `CONFIDENCE: .` or `CONFIDENCE: 95` cannot produce `NaN` or dominate weights; `callInProcessSkillWithTimeout` clears its `setTimeout` on resolve; `in-process-skill-registry` forwards `context`.

## Component C-D2-05 — Nucleus Kernel, HTTP Adapter, Plugin Registry & Thin Dispatch
- **UC-D2-13 (Nucleus Public Exports & Import Hygiene)**
  - *Main*: Consumers import `0xray/nucleus` or `0xray/nucleus/<subpath>` cleanly without triggering side effects or pulling in all 25 MCP knowledge-skill servers.
  - *Alt/Exc*: `package.json` exports both `./nucleus` and `./nucleus/*`; `default-plugins.ts` is not eagerly imported by `src/nucleus/index.ts`.
- **UC-D2-14 (handleGovernRequest & GovernHTTPAdapter Lifecycle)**
  - *Main*: `handleGovernRequest()` normalizes proposals and forwards all `GovernOptions` to `GovernanceService.govern()`; `GovernHTTPAdapter` serves `POST /govern` and shuts down cleanly.
  - *Alt/Exc*: Invalid request throws 400; `shutdown()` closes the listening `http.Server` handle.
- **UC-D2-15 (Default Plugins Registration & Thin Dispatch)**
  - *Main*: `registerDefaultPlugins()` registers knowledge-skill servers and reports any failures in `result.failed`; `scoreAndRoute()` scores complexity and routes via Goggles plane + memory routing.
  - *Alt/Exc*: Failed plugin registration appends server name to `failed[]`; single-card route matches its documented non-researcher contract without import-time side effects.

## Component C-D2-06 — Nucleus Confer, Autonomy, Synthesis & Aside-Worktree Boundaries
- **UC-D2-16 (Confer Quorum & Host Port Safety)**
  - *Main*: `runConferQuorum()` invokes mandatory consult agents, validates explicit `Verdict:`/`DECISION:` lines, and persists consult receipts.
  - *Alt/Exc*: Fixture confer is blocked outside tests; `conferAskPath()` rejects or sanitizes path-traversal characters in `todoId`.
- **UC-D2-17 (Autonomy, Synthesis & Delegation Boundaries)**
  - *Main*: `autonomy-kernel.ts` builds lead-dev & synthesis plans citing Codex `[59, 67, 68, 69]`; `synthesis-completion.ts` refreshes meta-inference without blocking cleared checkpoints.
  - *Alt/Exc*: Failure in memory routing feedback is isolated and never re-blocks a cleared checkpoint.
- **UC-D2-18 (Aside-Worktree CWD Validation & Git Provisioning)**
  - *Main*: `validateAsideWorktreeCwd()` verifies spawn `cwd` matches the active aside worktree; `provisionGitWorktree()` provisions branch worktrees safely via `execFileSync`.
  - *Alt/Exc*: Missing or mismatched `cwd` fails closed; existing non-worktree path returns `ok: false` without overwriting.
