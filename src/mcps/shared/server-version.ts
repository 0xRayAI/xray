import { readFileSync } from "node:fs";

/** Version reported when no source resolves; the server still starts. */
export const UNKNOWN_MCP_SERVER_VERSION = "0.0.0-unknown";

function readJson(url: URL): Record<string, any> | null {
  try {
    const value: unknown = JSON.parse(readFileSync(url, "utf8"));
    return value && typeof value === "object" ? value as Record<string, any> : null;
  } catch {
    return null;
  }
}

/**
 * Resolve the 0xray version for a package root. Never throws: when no source
 * resolves it writes one warning to stderr (stdout is the MCP stdio channel)
 * and returns UNKNOWN_MCP_SERVER_VERSION.
 */
export function resolveMcpServerVersion(root: URL): string {
  const pkgUrl = new URL("package.json", root);
  const inventoryUrl = new URL(".xray/foundry-inventory.json", root);
  const installedUrl = new URL("node_modules/0xray/package.json", root);
  const candidates = [
    () => {
      const pkg = readJson(pkgUrl);
      return pkg?.name === "0xray" ? pkg.version : undefined;
    },
    // A worn suit copies dist into the consumer project and records its source version.
    () => {
      const mill = readJson(inventoryUrl)?.mill;
      return mill?.name === "0xray" ? mill.version : undefined;
    },
    () => {
      const installed = readJson(installedUrl);
      return installed?.name === "0xray" ? installed.version : undefined;
    },
  ];
  for (const candidate of candidates) {
    const version: unknown = candidate();
    if (typeof version === "string" && version) return version;
  }
  process.stderr.write(
    `[0xray] MCP server version not found; reporting ${UNKNOWN_MCP_SERVER_VERSION}. Tried: ${[pkgUrl, inventoryUrl, installedUrl].map((u) => u.pathname).join(", ")}\n`,
  );
  return UNKNOWN_MCP_SERVER_VERSION;
}

let cachedVersion: string | undefined;

/** Read the version of the 0xray package that contains this module. */
export function getMcpServerVersion(): string {
  if (cachedVersion === undefined) cachedVersion = resolveMcpServerVersion(new URL("../../../", import.meta.url));
  return cachedVersion;
}
