import { readFileSync } from "node:fs";

function readJson(url: URL): Record<string, any> | null {
  try {
    const value: unknown = JSON.parse(readFileSync(url, "utf8"));
    return value && typeof value === "object" ? value as Record<string, any> : null;
  } catch {
    return null;
  }
}

let cachedVersion: string | undefined;

/** Read the version of the 0xray package that contains this module. */
export function getMcpServerVersion(): string {
  if (cachedVersion !== undefined) return cachedVersion;
  const root = new URL("../../../", import.meta.url);
  const pkg = readJson(new URL("package.json", root));
  const candidates = [
    () => pkg?.name === "0xray" ? pkg.version : undefined,
    // A worn suit copies dist into the consumer project and records its source version.
    () => {
      const mill = readJson(new URL(".xray/foundry-inventory.json", root))?.mill;
      return mill?.name === "0xray" ? mill.version : undefined;
    },
    () => {
      const installed = readJson(new URL("node_modules/0xray/package.json", root));
      return installed?.name === "0xray" ? installed.version : undefined;
    },
  ];
  for (const candidate of candidates) {
    const version: unknown = candidate();
    if (typeof version === "string" && version) {
      cachedVersion = version;
      return version;
    }
  }
  throw new Error("Unable to read the 0xray package version");
}
