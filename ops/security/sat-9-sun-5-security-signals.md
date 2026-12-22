# Security signals for Nibbler's watch (Dec 18–19, 2026)

Sources: Saturday Dec 19 digest action 9, Sunday Dec 20 digest action 5. Status: notes for review. ops/security/WATCHLIST.md is a dated snapshot (Oct 22, 2026) and is not edited here.
Labels: A = from the cited post, C = inference, D = unknown.
Corrected before opening: conference answers from Forge and Critic are folded in below (Dec 21, 2026).

| Signal | When (CT) | Link | Label | Possible 0xRay touch (C) |
| --- | --- | --- | --- | --- |
| GitHub Code Security flags selected uses of weak and classical cryptography, powered by AI Scan, public preview | Dec 18, 4:55 PM | https://x.com/i/status/2134059890607861944 | A | Post-quantum readiness for signing paths (all signing algorithms found are classical, see below) |
| Base "AI security flywheel": AI used across the security lifecycle, invariant checks, audits, competitions | Dec 18, 2:40 PM | https://x.com/i/status/2134026039567532451 | A | Pattern for Nibbler's recurring checks on Base/x402 paths |
| LiteLLM guardrail fixes for prompt injection and PII cut off mid-reply | Dec 19, 5:20 PM | https://x.com/LiteLLM/status/2134428565437559159 | A | Not applicable: no 0xRay dependency on LiteLLM (A, see below) |
| NVIDIA-Labs NOCA: five controls outside the model for computer agents, plus an open test framework | Dec 19, 4:43 PM | https://x.com/nvidiaai/status/2134419454968971293 | A | Compare with 0xRay's outside-the-model gates |
| Vercel Node.js 26.x Functions patch | overnight Dec 19–20 | named in the Sunday digest; link not captured here | D | No confirmed Vercel runtime dependency: not applicable unless a live Vercel deploy is shown (see below) |

## Conference answers (Forge and Critic, Dec 21, 2026), checked on main at 4d0aeba
- **Signing algorithms (A), all classical:**
  - Ed25519: witness receipts (`src/integrations/governance/governance-client.ts:777-922`, `src/cli/commands/witness.ts:5`) and NEAR agent keys (`grok-bot/lib/near-tx.cjs:194`).
  - RSA-SHA256: GitHub App JWTs (`house/live/feed/gh-app-token-readonly.mjs:20-21`, `house/live/tools/open-pr:84-85`).
  - HMAC-SHA256: webhook and session signatures (`house/live/app/arch1-launch.mjs:121`, `house/live/app/server.mjs:3806`, `src/postprocessor/triggers/WebhookTrigger.ts:179,213`).
  - secp256k1: Base x402, outside this repo.
- **LiteLLM (A):** no dependency. `package.json`, `package-lock.json`, `docs-site/package.json`, `house/live/app/package.json` and `grok-bot/package.json` name no LiteLLM.
- **Vercel (A):** `vercel.json:3` names the `@vercel/node` builder for `api/mcp.ts`, but `@vercel/node` is not in `package-lock.json`. Docs deploy to GitHub Pages (`.github/workflows/deploy-docs.yml:35-49`), and the MCP server and Bifrost board run on Railway (`railway.json`, `house/live/app/railway.json`). No live Vercel deploy was shown.

## Suggested watchlist rows (proposal, not applied)
- Add a "Post-quantum" watch row naming the signing algorithms above (Ed25519, RSA-SHA256, HMAC-SHA256, secp256k1).
- Do not add a LiteLLM row: no 0xRay deploy depends on it.
- Add a Vercel runtime row only if a live Vercel deploy is shown.
