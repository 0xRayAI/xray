import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));

async function initialize(server: Server): Promise<any> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(serverTransport);
    const response = new Promise<any>((resolve) => {
      clientTransport.onmessage = (message) => resolve(message);
    });
    await clientTransport.start();
    await clientTransport.send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "version-test", version: "0" },
      },
    });
    return await response;
  } finally {
    await server.close();
  }
}

describe("MCP server version", () => {
  it("reports the root package.json version from every MCP server", async () => {
    const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    const dirs = [join(root, "src/mcps"), join(root, "src/mcps/knowledge-skills")];
    const files = dirs.flatMap((dir) =>
      readdirSync(dir)
        .filter((name) => name.endsWith(".server.ts"))
        .map((name) => join(dir, name)),
    );
    const { XrayKnowledgeSkillBase } = await import("../../mcps/shared/knowledge-skill-base.js");
    const results: { file: string; version: unknown }[] = [];

    for (const file of [...files, join(root, "src/mcps/orchestrator/server.ts")]) {
      const mod = await import(/* @vite-ignore */ pathToFileURL(file).href);
      for (const exported of new Set(Object.values(mod))) {
        if (typeof exported !== "function") continue;
        const isOrchestrator = file.endsWith("/orchestrator/server.ts") && exported.name === "OrchestratorServer";
        if (!isOrchestrator && !(exported.prototype instanceof XrayKnowledgeSkillBase)) continue;
        const instance = new (exported as new () => { server: Server })();
        const response = await initialize(instance.server);
        results.push({ file: file.slice(root.length), version: response.result?.serverInfo?.version });
      }
    }

    expect(results.length).toBeGreaterThanOrEqual(30);
    expect(results).toEqual(results.map(({ file }) => ({ file, version })));
  });
});
