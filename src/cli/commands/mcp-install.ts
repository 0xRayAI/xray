import { existsSync, readFileSync, writeFileSync, mkdirSync, cpSync, rmSync } from "fs";
import { join, dirname, resolve, sep } from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";
import { getConfigDir } from "../../core/config-paths.js";

// dist/cli/commands or src/cli/commands -> package root
const packageRoot = resolve(fileURLToPath(new URL("../../..", import.meta.url)));

/** Registry names become directory names; reject anything that could escape the install root. */
function isSafeMCPName(name: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) && !name.includes("..");
}

interface MCPSource {
  name: string;
  url: string;
  description?: string;
  license?: string;
  category?: string;
  env?: string[];
}

interface MCPConfig {
  sources: MCPSource[];
}

function getMCPConfigPath(): string {
  return join(process.cwd(), ".xray", "mcp-registry.json");
}

function getBundledMCPRegistry(): MCPConfig | null {
  const paths = [
    join(packageRoot, "dist", "mcps", "registry.json"),
    join(packageRoot, "src", "mcps", "registry.json"),
    join(process.cwd(), "src", "mcps", "registry.json"),
    join(process.cwd(), "dist", "mcps", "registry.json"),
    join(process.cwd(), "node_modules", "0xray", "dist", "mcps", "registry.json"),
    join(process.cwd(), "node_modules", "0xray", "src", "mcps", "registry.json"),
  ];
  for (const p of paths) {
    if (existsSync(p)) {
      return JSON.parse(readFileSync(p, "utf-8"));
    }
  }
  return null;
}

function getMCPRegistry(): MCPConfig {
  const bundled = getBundledMCPRegistry();
  const localPath = getMCPConfigPath();

  if (existsSync(localPath)) {
    const local = JSON.parse(readFileSync(localPath, "utf-8")) as MCPConfig;
    if (bundled) {
      const names = new Set(bundled.sources.map((s) => s.name));
      for (const s of local.sources) {
        if (!names.has(s.name)) bundled.sources.push(s);
      }
      return bundled;
    }
    return local;
  }

  return bundled ?? { sources: [] };
}

function findMCPSource(name: string): MCPSource | undefined {
  return getMCPRegistry().sources.find(
    (s) => s.name === name || s.url.includes(name)
  );
}

function getInstalledMCPsPath(): string {
  const configDir = getConfigDir();
  return join(configDir, "installed-mcps.json");
}

function getInstalledMCPs(): Record<string, MCPSource> {
  const path = getInstalledMCPsPath();
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, "utf-8"));
  } catch {
    return {};
  }
}

function saveInstalledMCPs(mcps: Record<string, MCPSource>): void {
  const path = getInstalledMCPsPath();
  const configDir = dirname(path);
  if (!existsSync(configDir)) {
    mkdirSync(configDir, { recursive: true });
  }
  writeFileSync(path, JSON.stringify(mcps, null, 2), "utf-8");
}

function showHelp(): void {
  console.log(`
0xRay MCP Installer

Usage:
  npx 0xray mcp:install <name>   Install an MCP server from registry
  npx 0xray mcp:list           List available MCP servers
  npx 0xray mcp:status        Show installed MCPs
  npx 0xray mcp:remove <name> Remove an installed MCP

Examples:
  npx 0xray mcp:install xmcp              # Install X (Twitter) MCP
  npx 0xray mcp:install github-mcp      # Install GitHub MCP
  npx 0xray mcp:list             # See all available
  npx 0xray mcp:remove xmcp      # Remove X MCP

Environment Variables:
  Each MCP requires specific env vars. Check documentation at:
  https://github.com/0xRay-community/<name>
`);
}

function listMCPs(): void {
  const registry = getMCPRegistry();
  console.log("\n📦 Available Community MCPs:\n");
  console.log("| Name            | Category           | Description |");
  console.log("|----------------|-------------------|-------------|");
  for (const mcp of registry.sources) {
    const cat = mcp.category || "other";
    const desc = mcp.description?.slice(0, 30) || "-";
    console.log(`| ${mcp.name.padEnd(15)} | ${cat.padEnd(16)} | ${desc} |`);
  }
  console.log(`\nTotal: ${registry.sources.length} MCPs`);
  console.log("\nInstall: npx 0xray mcp:install <name>");
}

function showStatus(): void {
  const installed = getInstalledMCPs();
  const keys = Object.keys(installed);
  
  if (keys.length === 0) {
    console.log("\n❌ No MCPs installed.\n");
    console.log("Run: npx 0xray mcp:list to see available MCPs\n");
    return;
  }

  console.log("\n✅ Installed MCPs:\n");
  for (const [name, mcp] of Object.entries(installed)) {
    console.log(`  - ${name}: ${mcp.description || mcp.url}`);
  }
}

async function installMCP(name: string): Promise<void> {
  const source = findMCPSource(name);
  if (!source) {
    console.error(`\n❌ MCP "${name}" not found in registry.`);
    console.log("\nRun: npx 0xray mcp:list to see available MCPs");
    process.exit(1);
  }

  const installed = getInstalledMCPs();
  
  if (installed[source.name]) {
    console.log(`\n⚠️  ${source.name} is already installed.`);
    console.log(`Run: npx 0xray mcp:remove ${source.name} first`);
    process.exit(1);
  }

  console.log(`\n📦 Installing ${source.name}...`);
  console.log(`   Source: ${source.url}`);

  try {
    if (!isSafeMCPName(source.name)) {
      console.error(`\n❌ Invalid MCP name: ${source.name}`);
      process.exit(1);
    }
    const mcpsRoot = resolve(process.cwd(), ".opencode", "mcps");
    const installDir = resolve(mcpsRoot, source.name);
    if (!installDir.startsWith(mcpsRoot + sep)) {
      console.error(`\n❌ Invalid MCP name: ${source.name}`);
      process.exit(1);
    }
    if (source.url.startsWith("-")) {
      console.error(`\n❌ Invalid MCP source URL: ${source.url}`);
      process.exit(1);
    }
    
    if (!existsSync(dirname(installDir))) {
      mkdirSync(dirname(installDir), { recursive: true });
    }
    if (!existsSync(installDir)) {
      mkdirSync(installDir, { recursive: true });
    }

    // execFileSync + "--": no shell, and a URL starting with "-" is never read as a git option.
    execFileSync("git", ["clone", "--", source.url, installDir], {
      stdio: "inherit",
    });

    installed[source.name] = source;
    saveInstalledMCPs(installed);

    console.log(`\n✅ ${source.name} installed successfully!`);
    console.log(`\n📝 Environment variables needed:`);
    if (source.env) {
      for (const env of source.env) {
        console.log(`   - ${env}`);
      }
    }
    console.log(`\n📁 Location: ${installDir}`);
    console.log(`\n─── SETUP INSTRUCTIONS ───`);
    console.log(`\n1. Configure environment variables:`);
    console.log(`   export ${source.env?.[0] || 'API_KEY'}=your_key_here`);
    console.log(`\n2. Add to your MCP client:\n`);
    
    if (source.name === 'xmcp') {
      console.log(`   Claude Desktop: Add to claude_desktop_config.json`);
      console.log(`   {"mcpServers":{"xmcp":{"command":"node","args":["${installDir}/dist/index.js"],"env":{"X_BEARER_TOKEN":"your_token"}}}`);
    } else if (source.name === 'github-mcp') {
      console.log(`   Add: {"mcpServers":{"github-mcp":{"command":"npx","args":["-y","@divyanshvn/github-mcp-server"],"env":{"GITHUB_TOKEN":"ghp_..."}}}`);
    } else if (source.name === 'discord-mcp') {
      console.log(`   Add: {"mcpServers":{"discord-mcp":{"command":"docker","args":["run","--rm","-i","-e","DISCORD_TOKEN=your_token","pasympa/discord-mcp"]}}`);
    } else {
      console.log(`   Claude Desktop: Edit ~/Library/Application\\ Support/Claude/claude_desktop_config.json`);
      console.log(`   Cursor: Edit ~/.cursor/mcp.json`);
    }
    console.log(`\n3. Start the MCP server:`);
    console.log(`   cd ${installDir} && npm install && npm start`);
    console.log(`\n4. Restart your MCP client to load the new server.`);

  } catch (error) {
    console.error(`\n❌ Failed to install ${source.name}:`, error);
    process.exit(1);
  }
}

function removeMCP(name: string): void {
  const installed = getInstalledMCPs();
  
  if (!installed[name]) {
    console.error(`\n❌ ${name} is not installed.`);
    process.exit(1);
  }

  const installDir = join(process.cwd(), ".opencode", "mcps", name);

  if (existsSync(installDir)) {
    rmSync(installDir, { recursive: true, force: true });
  }

  delete installed[name];
  saveInstalledMCPs(installed);

  console.log(`\n✅ Removed ${name}`);
}

export type McpInstallerAction =
  | { kind: "list" | "status" | "help" }
  | { kind: "install" | "remove"; name?: string }
  | { kind: "unknown"; command: string };

const MCP_INSTALLER_ALIASES: Record<string, string> = {
  "mcp:list": "list",
  "mcp-list": "list",
  "mcp:status": "status",
  "mcp-status": "status",
  "mcp:install": "install",
  "mcp-install": "install",
  "mcp:remove": "remove",
  "mcp-remove": "remove",
};

/** Colon and hyphen forms documented on `npx 0xray` map to the bare dispatcher verbs. */
export function normalizeMcpInstallerToken(command: string | undefined): string | undefined {
  if (command === undefined) return undefined;
  return MCP_INSTALLER_ALIASES[command] ?? command;
}

export function classifyMcpInstallerArgs(args: readonly string[]): McpInstallerAction {
  const raw = args[0];
  const command = normalizeMcpInstallerToken(raw);
  if (command === undefined || command === "status") return { kind: "status" };
  if (command === "list") return { kind: "list" };
  if (command === "help" || command === "--help" || command === "-h") return { kind: "help" };
  if (command === "install" || command === "remove") {
    const name = args[1];
    return name === undefined ? { kind: command } : { kind: command, name };
  }
  return { kind: "unknown", command: raw ?? command };
}

const isDirectRun =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

async function main(): Promise<void> {
  if (!isDirectRun) return;
  const args = process.argv.slice(2);
  const command = normalizeMcpInstallerToken(args[0]);

  switch (command) {
    case "list":
      listMCPs();
      break;
    case "status":
    case undefined:
      showStatus();
      break;
    case "install":
      const name = args[1];
      if (!name) {
        console.error("\nUsage: npx 0xray mcp:install <name>");
        console.log("Run: npx 0xray mcp:list to see available MCPs");
        process.exit(1);
      }
      await installMCP(name);
      break;
    case "remove":
      const removeName = args[1];
      if (!removeName) {
        console.error("\nUsage: npx 0xray mcp:remove <name>");
        process.exit(1);
      }
      removeMCP(removeName);
      break;
    case "help":
    case "--help":
    case "-h":
      showHelp();
      break;
    default:
      console.error(`\nUnknown command: ${command}`);
      showHelp();
      process.exit(1);
  }
}

main().catch((error) => {
  console.error("Error:", error);
  process.exit(1);
});

// Export CLI entry points
export function listMCPsCommand(): void {
  listMCPs();
}

export function showMCPStatusCommand(): void {
  showStatus();
}

export async function installMCPCommand(name: string): Promise<void> {
  if (!name) {
    console.error("\nUsage: npx 0xray mcp:install <name>");
    console.log("Run: npx 0xray mcp:list to see available MCPs");
    process.exit(1);
  }
  await installMCP(name);
}

export function removeMCPCommand(name: string): void {
  if (!name) {
    console.error("\nUsage: npx 0xray mcp:remove <name>");
    process.exit(1);
  }
  removeMCP(name);
}