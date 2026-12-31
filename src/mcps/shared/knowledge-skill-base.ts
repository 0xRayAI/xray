import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { getMcpServerVersion } from "./server-version.js";
import { frameworkLogger } from "../../core/framework-logger.js";
import { createGracefulShutdown } from "../../utils/shutdown-handler.js";
import {
  limitKnowledgeResponse,
  validateKnowledgeFsArgs,
  withKnowledgeFsBudget,
} from "./knowledge-skill-fs.js";

const FILESYSTEM_SKILL_SERVERS = new Set([
  "code-analyzer", "code-review", "database-design", "performance-optimization",
  "project-analysis", "refactoring-strategies", "security-audit",
  "documentation-generation", "testing-strategy",
]);

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: object;
}

const guardedHandlers = new WeakSet<(args: unknown) => Promise<any>>();

export class XrayKnowledgeSkillBase {
  protected tools: ToolDefinition[] = [];
  protected handlers: Record<string, (args: unknown) => Promise<any>> = {};

  protected server: Server;
  protected serverName: string;

  constructor(serverName: string) {
    this.serverName = serverName;
    this.server = new Server(
      { name: serverName, version: getMcpServerVersion() },
      { capabilities: { tools: {} } },
    );
  }

  protected setupToolHandlers(): void {
    if (FILESYSTEM_SKILL_SERVERS.has(this.serverName)) {
      for (const [name, handler] of Object.entries(this.handlers)) {
        if (guardedHandlers.has(handler)) continue;
        const guarded = async (args: unknown): Promise<any> =>
          withKnowledgeFsBudget(async () => {
            const safeArgs = validateKnowledgeFsArgs(this.serverName, args);
            return limitKnowledgeResponse(await handler(safeArgs));
          });
        guardedHandlers.add(guarded);
        this.handlers[name] = guarded;
      }
    }
    this.setupListToolsHandler();
    this.setupCallToolHandler();
  }

  protected setupListToolsHandler(): void {
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: this.tools.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
      })),
    }));
  }

  protected setupCallToolHandler(): void {
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;
      const handler = this.handlers[name];
      if (!handler) {
        throw new Error(`Unknown tool: ${name}`);
      }
      try {
        return await handler(args);
      } catch (error) {
        return {
          content: [{ type: "text", text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
          isError: true,
        };
      }
    });
  }

  async run(): Promise<void> {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    createGracefulShutdown({ serverName: this.serverName, server: this.server });
    await frameworkLogger.log(this.serverName, "server-started", "success");
  }
}
