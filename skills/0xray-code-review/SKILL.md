---
name: 0xray-code-review
description: Review proposed code changes for bugs, security problems, and conflicts with project rules. Use when the user asks to review a change or a pull request.
---

# Review changes with 0xRay

1. Read the proposed diff and the surrounding code.
2. Use the xray-code-review and xray-enforcer MCP servers when available. Otherwise review the diff directly and say that those servers were unavailable.
3. Check the change against .xray/codex.json if that file exists.
4. Report each problem with its file, why it matters, and a suggested fix.
5. Do not merge, deploy, or change files unless the user asks.
