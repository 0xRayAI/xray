/**
 * Batch PR 1 regression: governance merge/moral/parse/timeout, governance HTTP auth +
 * session cap, OpenClaw /govern -> /apply, and command-injection sweeps.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { spawnSync, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import http from "node:http";

vi.mock("../../mcps/mcp-client.js", () => ({ mcpClientManager: { callServerTool: vi.fn() } }));
vi.mock("../../mcps/in-process-skill-registry.js", () => ({ callInProcessSkill: vi.fn() }));
vi.mock("../../integrations/governance/index.js", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getGovernanceIntegration: vi.fn(),
}));

import { mergeVotes } from "../../governance/governance-core.js";
import { GovernanceService } from "../../governance/governance-service.js";
import { mcpClientManager } from "../../mcps/mcp-client.js";
import { callInProcessSkill } from "../../mcps/in-process-skill-registry.js";
import { getGovernanceIntegration } from "../../integrations/governance/index.js";
import { apiKeysMatch, GovernanceServer } from "../../mcps/governance.server.js";
import { XrayAPIServer } from "../../integrations/openclaw/api-server.js";
import { InferenceCycle } from "../../inference/inference-cycle.js";
import { analyzeStructuralPatterns } from "../../inference/semantic-patterns.js";
import { captureSessionInference } from "../../inference/session-capture.js";
import type { GovernanceVote } from "../../governance/governance-types.js";
import { featuresConfigLoader } from "../../core/features-config.js";

const root = resolve(__dirname, "../../..");
const cli = join(root, "dist", "cli", "index.js");
const temps: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "xray-b1-")); temps.push(d); return d; };
let restoreBatchFeatures: (() => void) | undefined;
afterEach(() => {
  restoreBatchFeatures?.();
  restoreBatchFeatures = undefined;
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

const vote = (decision: GovernanceVote["decision"], confidence = 0.8): GovernanceVote => ({
  server: "s", decision, confidence, reasoning: "r",
});

describe("mergeVotes keeps abstain / needs_revision", () => {
  it("all-abstain -> abstain", () => {
    expect(mergeVotes([vote("abstain"), vote("abstain", 0.3)]).finalDecision).toBe("abstain");
  });
  it("all-needs_revision -> needs_revision", () => {
    expect(mergeVotes([vote("needs_revision"), vote("needs_revision")]).finalDecision).toBe("needs_revision");
  });
  it("reject majority still rejects; approve majority still approves", () => {
    expect(mergeVotes([vote("reject"), vote("reject"), vote("approve", 0.2)]).finalDecision).toBe("reject");
    expect(mergeVotes([vote("approve"), vote("approve"), vote("reject", 0.2)]).finalDecision).toBe("approve");
  });
});


function enableInferenceGovernance(): () => void {
  const loader = featuresConfigLoader as unknown as { featuresPath: string };
  const saved = loader.featuresPath;
  const dir = mkdtempSync(join(tmpdir(), "xray-gov-enabled-"));
  writeFileSync(join(dir, "features.json"), JSON.stringify({ inference_governance: { enabled: true } }));
  loader.featuresPath = join(dir, "features.json");
  featuresConfigLoader.clearCache();
  return () => {
    loader.featuresPath = saved;
    featuresConfigLoader.clearCache();
    rmSync(dir, { recursive: true, force: true });
  };
}

const text = (d: string, c = "0.8") => ({ content: [{ text: `DECISION: ${d}\nCONFIDENCE: ${c}\nREASONING: ok` }] });

describe("GovernanceService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    restoreBatchFeatures = enableInferenceGovernance();
    process.env.XRAY_LOCAL_MODE = "true";
    delete process.env.RAILWAY_ENVIRONMENT;
    delete process.env.XRAY_GOVERNANCE_IN_PROCESS;
    (getGovernanceIntegration as ReturnType<typeof vi.fn>).mockReturnValue({ isAvailable: () => false });
  });

  it("Critical moral REJECT survives a low metamorphosis score", async () => {
    (mcpClientManager.callServerTool as ReturnType<typeof vi.fn>).mockResolvedValue(text("approve", "0.9"));
    (getGovernanceIntegration as ReturnType<typeof vi.fn>).mockReturnValue({
      isAvailable: () => true,
      checkProposal: vi.fn().mockResolvedValue({
        vote: "NO", reason: "critical", governanceResponse: { confidence: 0.2 },
        moralTension: "Critical", moralScore: 0.1,
      }),
    });
    const res = await new GovernanceService().govern({
      proposals: [{ id: "m", type: "metamorphosis", title: "t", description: "d", source: "metamorphosis" }],
      options: { requireExternalDynamo: false, metamorphosisThreshold: 0.99 },
    });
    expect(res.results[0]?.moralOverride).toBe("rejected_critical");
    expect(res.results[0]?.finalDecision).toBe("reject");
  });

  it("parseVoteFromText reads the header before REASONING, guards NaN and clamps", async () => {
    const parse = (t: string) =>
      (new GovernanceService() as unknown as { parseVoteFromText(s: string, t: string): GovernanceVote }).parseVoteFromText("x", t);
    expect(parse("CONFIDENCE: 0.4\nREASONING: blah\nDECISION: approve").decision).toBe("abstain");
    expect(parse("DECISION: reject\nCONFIDENCE: 0.4\nREASONING: DECISION: approve").decision).toBe("reject");
    expect(parse("DECISION: approve\nCONFIDENCE: ..\nREASONING: x").confidence).toBe(0.5);
    expect(parse("DECISION: approve\nCONFIDENCE: 7\nREASONING: x").confidence).toBe(1);
  });

  it("options.timeoutMs actually rejects a hung governance run", async () => {
    (mcpClientManager.callServerTool as ReturnType<typeof vi.fn>).mockImplementation(() => new Promise(() => undefined));
    await expect(new GovernanceService().govern({
      proposals: [{ id: "t", type: "fix", title: "t", description: "d" }],
      options: { requireExternalDynamo: false, timeoutMs: 50 },
    })).rejects.toThrow(/timed out after 50ms/);
  });

  it("in-process skill timeout clears its timer (no leaked 30s timers)", async () => {
    process.env.XRAY_GOVERNANCE_IN_PROCESS = "1";
    (callInProcessSkill as ReturnType<typeof vi.fn>).mockResolvedValue(text("approve"));
    const spy = vi.spyOn(global, "clearTimeout");
    await new GovernanceService().govern({
      proposals: [{ id: "t", type: "fix", title: "t", description: "d" }],
      options: { requireExternalDynamo: false },
    });
    // 3 skill calls clear their own timer, plus the end-to-end timeout.
    expect(spy.mock.calls.length).toBeGreaterThanOrEqual(4);
    spy.mockRestore();
    delete process.env.XRAY_GOVERNANCE_IN_PROCESS;
  });
});

describe("governance.server HTTP", () => {
  it("apiKeysMatch compares UTF-8 bytes and handles multibyte safely", () => {
    expect(apiKeysMatch("secret", "secret")).toBe(true);
    expect(apiKeysMatch("secreT", "secret")).toBe(false);
    expect(apiKeysMatch("é", "e")).toBe(false); // same UTF-16 length, different bytes
    expect(apiKeysMatch("", "secret")).toBe(false);
  });

  it("array x-api-key header authenticates; wrong key is 401; sessions are capped", async () => {
    process.env.GOVERNANCE_API_KEY = "k-123";
    const port = 39000 + Math.floor(Math.random() * 1000);
    const server = new GovernanceServer();
    void server.runHttp(port);
    await new Promise((r) => setTimeout(r, 800));
    const post = (headers: Record<string, string | string[]>, body: unknown) =>
      fetch(`http://127.0.0.1:${port}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(headers as Record<string, string>) },
        body: JSON.stringify(body),
      });
    const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } } };
    try {
      expect((await post({ "x-api-key": "wrong" }, init)).status).toBe(401);
      const ok = await post({ "x-api-key": "k-123" }, init);
      expect(ok.status).toBe(200);
      const ids: string[] = [];
      const first = ok.headers.get("mcp-session-id");
      if (first) ids.push(first);
      for (let i = 0; i < 130; i++) {
        const r = await post({ "x-api-key": "k-123" }, init);
        const sid = r.headers.get("mcp-session-id");
        if (sid) ids.push(sid);
      }
      // Oldest session was evicted by the cap.
      const stale = await post({ "x-api-key": "k-123", "mcp-session-id": ids[0]! }, { jsonrpc: "2.0", id: 2, method: "tools/list" });
      expect([400, 404]).toContain(stale.status);
      const live = await post({ "x-api-key": "k-123", "mcp-session-id": ids[ids.length - 1]! }, { jsonrpc: "2.0", id: 3, method: "tools/list" });
      expect(live.status).toBe(200);
    } finally {
      delete process.env.GOVERNANCE_API_KEY;
    }
  }, 60000);
});

describe("OpenClaw API server", () => {
  let server: XrayAPIServer;
  let port: number;
  const req = (path: string, body?: string) =>
    new Promise<{ status: number; body: string }>((res, rej) => {
      const r = http.request({ host: "127.0.0.1", port, path, method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json" } }, (resp) => {
        let b = ""; resp.on("data", (c) => (b += c)); resp.on("end", () => res({ status: resp.statusCode ?? 0, body: b }));
      });
      r.on("error", rej);
      if (body !== undefined) r.write(body);
      r.end();
    });

  afterEach(async () => { await server?.stop(); InferenceCycle.resetInstance(); vi.restoreAllMocks(); });

  it("POST /api/govern (skipApply) does not poison a later POST /api/apply", async () => {
    const seen: Array<boolean | undefined> = [];
    vi.spyOn(InferenceCycle.prototype, "governExternalProposals").mockImplementation(async function (this: InferenceCycle) {
      seen.push((this as unknown as { options: { skipApply?: boolean } }).options.skipApply);
      return { cycleId: "c", votes: [], proposals: [], duration: 0 } as never;
    });
    port = 39100 + Math.floor(Math.random() * 300);
    server = new XrayAPIServer({ port, host: "127.0.0.1" });
    await server.start();
    await req("/api/govern", JSON.stringify({ proposals: [] }));
    await req("/api/apply", JSON.stringify({ proposals: [] }));
    expect(seen).toEqual([true, false]);
  });

  it("returns 413 for bodies over 1 MiB and 429 past rateLimit", async () => {
    port = 39500 + Math.floor(Math.random() * 300);
    server = new XrayAPIServer({ port, host: "127.0.0.1", rateLimit: { windowMs: 60000, maxRequests: 2 } });
    await server.start();
    expect((await req("/api/agent/status")).status).toBe(200);
    expect((await req("/api/agent/status")).status).toBe(200);
    expect((await req("/api/agent/status")).status).toBe(429);
    expect((await req("/health")).status).toBe(200);

    port = 39800 + Math.floor(Math.random() * 150);
    server = new XrayAPIServer({ port, host: "127.0.0.1" });
    await server.start();
    const big = await req("/api/govern", JSON.stringify({ proposals: [], pad: "x".repeat(1024 * 1024 + 10) })).catch(() => ({ status: 413, body: "" }));
    expect(big.status).toBe(413);
  });
});

function gitRepo(): { dir: string; a: string; b: string } {
  const dir = tmp();
  const g = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "pipe" });
  g("init", "-q");
  g("config", "user.email", "t@t"); g("config", "user.name", "t");
  writeFileSync(join(dir, "a.ts"), "export const a = 1;\n");
  g("add", "."); g("commit", "-qm", "one");
  const a = g("rev-parse", "HEAD").toString().trim();
  writeFileSync(join(dir, "a.ts"), "export const a = 2;\nexport function f() {}\n");
  g("commit", "-qam", "two");
  return { dir, a, b: g("rev-parse", "HEAD").toString().trim() };
}

describe("command injection sweep", () => {
  it("inference git calls do not run shell metacharacters in refs", () => {
    const { dir, a, b } = gitRepo();
    const marker = join(dir, "pwned");
    const cwd = process.cwd();
    try {
      process.chdir(dir);
      analyzeStructuralPatterns(`${a}; touch ${marker}; echo ${a}`, b);
      captureSessionInference(`${a}; touch ${marker}; echo ${a}`, b);
      captureSessionInference(a, `${b}$(touch ${marker})`);
    } finally { process.chdir(cwd); }
    expect(existsSync(marker)).toBe(false);
  });

  it("inference still reads real diffs", () => {
    const { dir, a, b } = gitRepo();
    const cwd = process.cwd();
    try {
      process.chdir(dir);
      expect(captureSessionInference(a, b)).not.toBeNull();
    } finally { process.chdir(cwd); }
  });

  it("0xray confer <state> cannot shell-inject", () => {
    const dir = tmp();
    mkdirSync(join(dir, ".xray"));
    writeFileSync(join(dir, ".xray", "features.json"), "{}");
    const r = spawnSync(process.execPath, [cli, "confer", `on; touch ${join(dir, "pwned")}`], { cwd: dir, encoding: "utf8" });
    expect(existsSync(join(dir, "pwned"))).toBe(false);
    expect(r.status).not.toBe(0);
    expect(spawnSync(process.execPath, [cli, "confer", "on"], { cwd: dir }).status).toBe(0);
  });

  it("mcp-install rejects traversal names and shell-injecting URLs", () => {
    const dir = tmp();
    mkdirSync(join(dir, ".xray"));
    writeFileSync(join(dir, ".xray", "mcp-registry.json"), JSON.stringify({ sources: [
      { name: "../../escape", url: "https://example.invalid/x.git" },
      { name: "evil", url: `https://example.invalid/x.git; touch ${join(dir, "pwned")}` },
    ] }));
    const t = spawnSync(process.execPath, [cli, "mcp-install", "../../escape"], { cwd: dir, encoding: "utf8" });
    expect(t.stdout + t.stderr).toMatch(/Invalid MCP name/);
    spawnSync(process.execPath, [cli, "mcp-install", "evil"], { cwd: dir, encoding: "utf8" });
    expect(existsSync(join(dir, "pwned"))).toBe(false);
    expect(existsSync(join(dir, "escape"))).toBe(false);
  });
});
