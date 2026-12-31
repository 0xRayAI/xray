# 0xRay

**AI OS for Agent Fleets and Factories.**

**5.0** — a suit that survives the context window.

0xRay gives your AI coding agent a **Suit**: the rules, memory, and checks it wears while it works, so it stays on task across long jobs and its work gets verified before anyone calls it done.

It works with the agent you already use: Grok, OpenCode, Hermes, OpenClaw, or Cursor. Requires Node 24 or newer (Node 24.22.3+ recommended; Node 22 is not supported).

## Quick start

Run these inside your project directory (if there is no `package.json` yet, run `npm init -y` first):

```bash
npm install 0xray@latest
npx 0xray wear       # Set up 0xray in this project (Git or non-Git)
npx 0xray doctor     # Check for setup problems
npx 0xray validate   # Verify that all required files are installed
npx 0xray status     # See what is installed and what to do next
```

`wear` sets up this project only. It writes `AGENTS.md` (the rules your agent reads before acting), the `.xray/` config, 7 MCP servers in `.mcp.json`, and project integrations for Grok, OpenCode, Hermes, OpenClaw, and Cursor (including `.cursor/hooks.json` and `.cursor/mcp.json`). It does not change machine-wide Grok, Hermes, or OpenClaw settings unless you set `XRAY_MACHINE_BRIDGES=1`. Outside a Git repo it still sets up Cursor project hooks and notes that Git hooks were skipped.

To undo the Cursor hook setup, run `npx 0xray unwear`. It restores your Cursor hooks to their state before `wear` in both Git and non-Git projects while keeping your other 0xRay files, skills, and project notes.

On npm 11, `npm install` may print a warning about the `0xray` install script. The warning is safe to ignore, and `wear` still links the bundled memory files. Run `npm install-scripts approve 0xray` to silence it.

**Optional next steps:**
- `npx 0xray upskill --help` — install or upgrade additional skills and project checks.
- `npx 0xray hotpack --help` — create, install, check, or switch from a verified test build.

## What the Suit gives your agent

- **Suit.** The rules and memory your AI wears so it stays on task across long jobs. By default, `wear` installs the core workflow and inspection skills so setup stays small; use `upskill` when you want more.
- **Review gates.** Changes are checked against your project rules in `.xray/codex.json` before they land.
- **Repertoire.** Long-term memory for your team's rules and lessons. It ships on. To turn it off, set `"enabled": false` under `memory_routing` in `.xray/features.json`.
- **Goggles** 🥽. `npx 0xray look dev` writes one view of your project to `.xray/state/LENS.md`, so the agent can see a layer without reading every file. Views: `dev`, `integration`, `domain`, and `ecosystem`. See the [Goggles plate](docs-site/docs/plates/goggles.md) and the [notes page plate](docs-site/docs/plates/notes-page.md).
- **Autonomy command.** On by default once the Suit is worn. Your agent plans the work in phases, hands each task to the right subagent, and keeps going until tests pass. Also available as `/autonomy-command`. Guide: [autonomy command](https://github.com/0xRayAI/xray/blob/main/docs-site/docs/guides/autonomy-command.md).
- **Witness.** `npx 0xray witness --pr <number> --head <sha>` records a signed verification receipt for a reviewed pull request and verifies its Ed25519 signature locally. It only records; it never merges.

## Everyday commands

| Command | What it does |
|---|---|
| `npx 0xray wear` | Sets up 0xRay in this project (Git or non-Git) |
| `npx 0xray doctor` | Checks for setup problems without changing files |
| `npx 0xray validate` | Verifies that all required 0xRay files and hooks are installed |
| `npx 0xray status` | Shows what 0xRay has installed and what to do next |
| `npx 0xray upskill --help` | Installs or upgrades additional skills and project checks |
| `npx 0xray hotpack --help` | Creates, installs, checks, or switches from a verified test build |
| `npx 0xray unwear` | Restores your Cursor hooks to their state before `wear` (Git or non-Git) |
| `npx 0xray look <view>` | Shows project guidance for `dev`, `integration`, `domain`, or `ecosystem` |
| `npx 0xray inspect --skip-live` | Runs an offline inspection of the project and its 0xRay configuration |
| `npx 0xray pulse` | Prints a one-line summary of setup and recent activity |
| `npx 0xray witness --pr <n> --head <sha>` | Records a signed verification receipt for a reviewed PR (record-only) |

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

## Using 0xRay as a plugin

0xRay – AI OS for Agent Fleets and Factories.

0xRay adds shared rules, memory, and review checks to the AI coding agents you already use. Give a task to one agent or divide it among several agents that work together. Each agent follows the same project rules, and proposed changes are checked against those rules and reviewed before they are called done.

The plugin provides seven MCP servers for planning and delegating work, exploring a codebase, loading skills, checking project rules, reviewing code, and making design decisions. Running the optional project setup, `npx 0xray wear`, writes the project configuration and installs project hooks for supported tools.

0xRay is free, open-source software under the MIT license. It requires Node 24 or newer. Source: https://github.com/0xRayAI/xray. Docs: https://docs.0xray.dev.

The plugin is described by `.grok-plugin/plugin.json` and `.cursor-plugin/plugin.json`. Both point to the seven MCP servers in `src/integrations/grok/plugin/0xray/.mcp.json` and to the two skills in `skills/`.

To test it:

```bash
# Requires Node 24+. In a new empty folder:
git init && npm init -y
npm install 0xray
npx 0xray wear
npx 0xray validate
```

Expect "Wear checks passed." Then open that folder in Grok Bot or Cursor, enable the 0xRay plugin, and ask the agent to review a small change. No account or test credentials are needed for the local setup.

### Network and setup disclosure

- The seven plugin MCP servers run through `npx` and download `0xray` from the npm registry.
- If a team has configured a Bifrost seat and key, hooks can send activity updates to `https://bifrost.0xray.dev`, or to the board set in `LIVE_URL`. The key is read from the user's `.burst/seat-keys` directory in the home folder, or from the directory set in `SEAT_KEYS_DIR`. Without a configured seat and key, this reporting is off.
- `npx 0xray wear` installs project hooks and may record the project in Grok's `.grok/trusted_folders.toml` file in the user's home directory.

## For maintainers

Wear writes the bridges through `install-bridges.cjs`. Factory hangar shops (`shop-extract`, `shop-witness`, `shop-pin`) can sit beside the mill plant, and `foundry.json` `shopPlant` names more shops. `foundry.json` `"plant": "@0xray/blip"` (aliases `"plant": "blip"` / `"plant": "sound"`) fastens whatever that mill package declares. A blip or sound seat fastens that plant only.

Before an upload, run the release gate:

```bash
npm run release:gate   # build + test + consumer smoke: pack, clean install, wear
npm run release:npm    # gate, then npm publish --access public
```

Do not run `release:major` to ship a 5.x fix, because that becomes 6.0.0. The patch number lives in `package.json` and the changelog.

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
