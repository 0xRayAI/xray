# 0xRay

**AI OS for Agent Fleets and Factories.**

**4.2** — a suit that survives the context window.

0xRay gives your AI coding agent a Suit: the rules, memory, and checks it wears while it works, so it stays on task through long jobs and its work gets checked before anyone calls it done. When the context window closes, the next session wakes with the job, the page, and the laws.

It runs on the agent you already use: Grok, OpenCode, Hermes, OpenClaw, or Cursor. The CLI packages `0xray` and `@0xray/foundry` accept Node >= 24. Doctor still asks for 24.22.3, and the board server stays on Node >= 24.22.3. Node 22 is not a supported runtime.

## Install

```bash
npm install 0xray
npx 0xray wear
npx 0xray status
```

`wear` sets up your project only. It writes `AGENTS.md` (the rules your agent reads before it acts), the `.xray/` config, 7 MCP servers in `.mcp.json`, and the bridges for Grok, OpenCode, Hermes, OpenClaw, and Cursor, including the Cursor project hooks (`.cursor/hooks.json` and `.cursor/mcp.json`). It does not change the Grok, Hermes, or OpenClaw settings shared across your whole machine unless you set `XRAY_MACHINE_BRIDGES=1`. Outside a git checkout it still writes the Cursor project hooks and prints that git hooks were skipped.

To remove the Suit, run `npx 0xray unwear` inside a git checkout. It restores the Cursor hook files your project had before wear. Outside a git checkout, `unwear` stops with `cursor-wear: not a git work tree`.

On npm 11, `npm install` may warn about the `0xray` install script. The warning is safe to ignore, and `wear` still links the vendored Repertoire. `npm install-scripts approve 0xray` silences it.

## What the Suit gives your agent

- **Suit.** The rules and memory your AI wears so it stays on task across long jobs. The default plant is **mill + inspect**: wear fastens the `mill` and `inspect` skills, not the full skill catalog.
- **Review gates.** Changes are checked against your project's rules, kept in `.xray/codex.json`, before they go through. The delegation gate cites the file before an implementation edit, and `exit-gate --git` is the leave check.
- **Repertoire.** Long-term memory for your team's rules and lessons. It ships on. To turn it off, set `"enabled": false` under `memory_routing` in `.xray/features.json`.
- **Goggles** 🥽. `npx 0xray look dev` writes one view of your project to `.xray/state/LENS.md`, so the agent can see a layer without reading every file. The views are `dev`, `integration`, `domain`, and `ecosystem`. See the [Goggles plate](docs-site/docs/plates/goggles.md) and the [notes page plate](docs-site/docs/plates/notes-page.md).
- **Autonomy command.** On by default once the Suit is worn. Your agent plans the work in phases, hands each task to the right subagent, and keeps going until the tests pass. Also available as `/autonomy-command`. Guide: [autonomy command](https://github.com/0xRayAI/xray/blob/main/docs-site/docs/guides/autonomy-command.md).
- **Witness.** `npx 0xray witness --pr <number> --head <sha>` records a signed solar witness receipt and checks its Ed25519 signature locally. It only records. It never decides a merge.

## Everyday commands

| Command | What it does |
|---|---|
| `npx 0xray wear` | Puts the Suit on this project |
| `npx 0xray unwear` | Removes the Suit and restores your earlier Cursor hook files (git checkout) |
| `npx 0xray status` | Shows what is installed and worn |
| `npx 0xray doctor` | Finds setup problems without changing anything |
| `npx 0xray look <view>` | Opens one Goggles view of the project |
| `npx 0xray inspect --skip-live` | Prints the mill receipt from the foundry that ships in this package |
| `npx 0xray pulse` | Prints a one-line health check of the worn Suit |
| `npx 0xray witness --pr <n> --head <sha>` | Records a verified witness receipt (record-only) |

## Set up one tool by hand

`wear` already sets up every supported tool. To redo just one, these are safe to run again:

```bash
npx 0xray grok install
npx 0xray opencode install
npx 0xray hermes install
npx 0xray openclaw install
```

Cursor is set up by `npx 0xray wear`.

## The 7 MCP servers

`wear` registers these in `.mcp.json`, and each one starts with `npx -y 0xray mcp <name>`.

| Server | What it does |
|---|---|
| `xray-governance` | Checks proposed changes against the rules |
| `xray-skills` | Gives the agent the bundled skills |
| `xray-orchestrator` | Plans the work and hands tasks to subagents |
| `xray-enforcer` | Checks code against the project rules |
| `xray-researcher` | Explores the codebase and finds implementations |
| `xray-code-review` | Reviews proposed changes for quality |
| `xray-architect-tools` | Helps with system design decisions |

## For maintainers

Wear writes the bridges through `install-bridges.cjs`. Factory hangar shops (`shop-extract`, `shop-witness`, `shop-pin`) can sit beside the mill plant, and `foundry.json` `shopPlant` names more shops. `foundry.json` `"plant": "@0xray/blip"` (aliases `"plant": "blip"` / `"plant": "sound"`) fastens whatever that mill package declares. A blip or sound seat fastens that plant only.

Before an upload, run the release gate:

```bash
npm run release:gate   # build + test + consumer smoke: pack, clean install, wear
npm run release:npm    # gate, then npm publish --access public
```

Do not run `release:major` to ship a 4.x fix, because that becomes 5.0.0. The patch number lives in `package.json` and the changelog.

## Docs

- [Getting started](https://github.com/0xRayAI/xray/blob/main/docs-site/docs/guides/getting-started.md)
- [Features since 3.1](https://github.com/0xRayAI/xray/blob/main/docs-site/docs/guides/features-since-3.1.md)
- [Memory routing](https://github.com/0xRayAI/xray/blob/main/docs-site/docs/guides/memory-routing.md) and [Repertoire](https://github.com/0xRayAI/xray/blob/main/docs-site/docs/guides/repertoire.md)
- [features.json settings](https://github.com/0xRayAI/xray/blob/main/docs-site/docs/guides/features-json.md)
- [Changelog](https://github.com/0xRayAI/xray/blob/main/CHANGELOG.md)
- Agent map: [llms.txt](llms.txt) · Skill catalog: [SKILLS.md](SKILLS.md) · Agent catalog: [AGENTS.md](AGENTS.md)
- Source and issues: [github.com/0xRayAI/xray](https://github.com/0xRayAI/xray)

## License

MIT. See [LICENSE](LICENSE).
