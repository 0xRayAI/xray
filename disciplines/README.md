# Disciplines

A discipline combines a Constitution, compiled gates, a receipt contract, and seat ownership above one or more skills.
Each `disciplines/<id>/discipline.json` follows `discipline.schema.json`.
Load disciplines with `loadDiscipline(id)` or `loadDisciplines()` from `0xray`.
After building, run `npm run check:disciplines` to validate the bundled manifests.

The loader only reads files. It never executes commands from a manifest.
Signed Dynamo witness receipts are optional and record-only, after green CI and Critic Strict PASS.

## Host pre-tool hooks

Grok, Cursor, OpenCode, Hermes, OpenClaw, Codex, and Claude Code use the shared fail-closed seam in
`src/integrations/hooks/host-pre-tool-gate.mjs`.

For Claude Code or Codex, configure a `PreToolUse` command hook that runs:

```sh
node /path/to/0xray/dist/integrations/claude/pre-tool-use.mjs
node /path/to/0xray/dist/integrations/codex/pre-tool-use.mjs
```

Use the command matching the host. Both hooks read the host's JSON event from stdin and exit with code 2 when the tool is denied.
