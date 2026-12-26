import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const repoRoot = process.cwd();

vi.mock("../../core/framework-logger.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../core/framework-logger.js")>();
  return { ...actual, frameworkLogger: { log: vi.fn(async () => undefined) } };
});

vi.mock("../../agents/registry.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../agents/registry.js")>();
  return { ...actual, validateRegistryConsistency: () => ({ valid: true, errors: [] }) };
});

vi.mock("../../architect/architectural-integrity.js", () => ({
  ensureCriticalComponents: vi.fn(async () => undefined),
}));

vi.mock("../../core/codex-injector.js", () => ({
  CodexInjector: class CodexInjector {},
  createXrayCodexInjectorHook: () => ({ name: "test" }),
}));

vi.mock("../../postprocessor/PostProcessor.js", () => ({
  PostProcessor: class LegacyPostProcessor {},
}));

vi.mock("../../plugin/plugin-logger.js", () => ({
  getOrCreateLogger: async () => ({ log: () => undefined, error: () => undefined }),
}));

const governance = {
  enabled: false,
  request_timeout_ms: 1234,
  min_confidence_threshold: 0.7,
  proposal_defaults: { source: "agent", onChain: false },
  local_mode: true,
  require_external_dynamo: false,
};

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}

function listCode(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__" || entry.name === "node_modules") continue;
      out.push(...listCode(full));
    } else if (/.(ts|tsx|js|mjs|cjs)$/.test(entry.name) && !/.(test|spec)./.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe("config-loader retirement and processor migration (#1491)", () => {
  let tmp: string;
  let features: typeof import("../../core/features-config.js");
  const g = globalThis as any;

  beforeEach(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "xray-1491-"));
    writeJson(path.join(tmp, ".xray", "features.json"), {
      processors: {
        description: "test",
        enabled: true,
        pre_processors: { enabled: true, priority_order: ["codexCompliance", "preValidate"] },
        post_processors: { enabled: true, priority_order: ["coverageAnalysis", "testExecution", "postProcessorChain"] },
      },
      inference_governance: governance,
    });
    process.chdir(tmp);
    vi.resetModules();
    features = await import("../../core/features-config.js");
    features.featuresConfigLoader.clearCache();
    delete g.xrayProcessorManager;
    delete g.xrayPostProcessor;
    delete g.xrayStateManager;
  });

  afterEach(() => {
    process.chdir(repoRoot);
    delete g.xrayProcessorManager;
    delete g.xrayPostProcessor;
    delete g.xrayStateManager;
    delete g.xrayPathResolver;
    delete g.xrayCodexInjector;
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("removes the deprecated loader and leaves no live imports of it", () => {
    expect(fs.existsSync(path.join(repoRoot, "src/core/config-loader.ts"))).toBe(false);
    const offenders: string[] = [];
    for (const dir of ["src", "scripts", "grok-bot", "house"]) {
      for (const file of listCode(path.join(repoRoot, dir))) {
        const text = fs.readFileSync(file, "utf8");
        if (/core[/\\]config-loader(?:\.[cm]?[jt]s)?|\b(?:xrayConfigLoader|XrayConfigLoader)\b/.test(text)) {
          offenders.push(path.relative(repoRoot, file));
        }
        if (path.dirname(file) === path.join(repoRoot, "src/core") && /["']\.\/config-loader(?:\.js)?["']/.test(text)) {
          offenders.push(path.relative(repoRoot, file));
        }
      }
    }
    expect([...new Set(offenders)]).toEqual([]);
  });

  it("ships the coalesced configuration in features.json and preserves inference governance", async () => {
    const shipped = JSON.parse(fs.readFileSync(path.join(repoRoot, "xray/features.json"), "utf8"));
    const worn = JSON.parse(fs.readFileSync(path.join(repoRoot, ".xray/features.json"), "utf8"));
    for (const config of [shipped, worn]) {
      expect(config.token_management).toEqual({
        maxPromptTokens: 20000,
        warningThreshold: 15000,
        modelLimits: {},
        contextPruning: { enabled: true, aggressivePruning: true, preserveCriticalContext: true },
      });
      expect(config.cache_settings).toEqual({
        enabled: true, max_size_mb: 25, ttl_seconds: 120, auto_cleanup_interval_seconds: 60,
      });
      expect(config.memory_management).toEqual({
        max_heap_mb: 512, gc_interval_ms: 30000, force_gc_on_threshold: true,
      });
      expect(config.inference_governance).toEqual({
        enabled: false,
        request_timeout_ms: 10000,
        min_confidence_threshold: 0.5,
        proposal_defaults: { source: "agent", onChain: false },
      });
    }
    expect(fs.existsSync(path.join(repoRoot, "xray/config.json"))).toBe(false);
    expect(fs.existsSync(path.join(repoRoot, ".xray/config.json"))).toBe(false);

    writeJson(path.join(tmp, ".xray", "config.json"), {
      token_management: { maxPromptTokens: 1111, warningThreshold: 999 },
      cache_settings: { enabled: true, max_size_mb: 7, ttl_seconds: 8, auto_cleanup_interval_seconds: 9 },
      role: "domain",
    });
    writeJson(path.join(tmp, ".xray", "features.json"), {
      token_management: { maxPromptTokens: 2222 },
      inference_governance: governance,
    });
    features.featuresConfigLoader.clearCache();
    const loaded = features.featuresConfigLoader.loadConfig() as any;
    expect(loaded.token_management.maxPromptTokens).toBe(2222);
    expect(loaded.token_management.warningThreshold).toBe(999);
    expect(loaded.cache_settings.max_size_mb).toBe(7);
    expect(loaded.inference_governance).toEqual(governance);

    const { createAgentDelegator } = await import("../../delegation/agent-delegator.js");
    const { XrayStateManager } = await import("../../state/state-manager.js");
    const state = new XrayStateManager(path.join(tmp, "state.json"), false);
    const delegator = createAgentDelegator(state, features.featuresConfigLoader);
    expect((delegator as any).configLoader).toBe(features.featuresConfigLoader);
  });

  it("activates the canonical processor pipeline without loading the legacy PostProcessor", async () => {
    const { activateXrayFramework } = await import("../../core/xray-activation.js");
    const { ProcessorManager } = await import("../../processors/processor-manager.js");
    await activateXrayFramework({
      enableOrchestrator: false,
      enableBootOrchestrator: false,
      enableStateManagement: true,
      enableHooks: false,
      enableCodexInjection: false,
      enableProcessors: true,
      enablePostProcessor: true,
    });

    expect(g.xrayProcessorManager).toBeInstanceOf(ProcessorManager);
    expect(g.xrayPostProcessor).toBe(g.xrayProcessorManager);
    const registered = g.xrayProcessorManager.getProcessors();
    expect(registered.get("codexCompliance")?.priority).toBe(10);
    expect(registered.get("preValidate")?.priority).toBe(20);
    expect(registered.get("coverageAnalysis")?.priority).toBe(5);
    expect(registered.get("testExecution")?.priority).toBe(15);
    expect(registered.get("postProcessorChain")?.priority).toBe(25);
    expect(features.featuresConfigLoader.loadConfig().inference_governance).toEqual(governance);

    const activation = fs.readFileSync(path.join(repoRoot, "src/core/xray-activation.ts"), "utf8");
    expect(activation).not.toMatch(/postprocessor\/PostProcessor/);
  });

  it("activates post-processing independently when processor activation is disabled", async () => {
    const { activateXrayFramework } = await import("../../core/xray-activation.js");
    const { ProcessorManager } = await import("../../processors/processor-manager.js");
    await activateXrayFramework({
      enableOrchestrator: false,
      enableBootOrchestrator: false,
      enableStateManagement: true,
      enableHooks: false,
      enableCodexInjection: false,
      enableProcessors: false,
      enablePostProcessor: true,
    });
    expect(g.xrayPostProcessor).toBeInstanceOf(ProcessorManager);
    expect(g.xrayPostProcessor.getProcessors().get("postProcessorChain")?.priority).toBe(25);
  });

  it("boots processors from the canonical features configuration", async () => {
    const { BootOrchestrator } = await import("../../core/boot-orchestrator.js");
    const { XrayStateManager } = await import("../../state/state-manager.js");
    const state = new XrayStateManager(path.join(tmp, "boot-state.json"), false);
    const boot = new BootOrchestrator({}, state);
    expect(await (boot as any).activateProcessors("test-job")).toBe(true);
    const manager = state.get<any>("processor:manager");
    expect(manager.getProcessors().get("codexCompliance")?.priority).toBe(10);
    expect(manager.getProcessors().get("preValidate")?.priority).toBe(20);
    expect(manager.getProcessors().get("coverageAnalysis")?.priority).toBe(5);
    expect(manager.getProcessors().get("postProcessorChain")?.priority).toBe(25);

    expect(await (boot as any).initializeDelegationSystem()).toBe(true);
    expect(state.get<any>("delegation:agent_delegator").configLoader).toBe(features.featuresConfigLoader);
  });

  it.each(["dist", "node_modules/0xray/dist"])("loads plugin processors from %s using canonical configuration", async (location) => {
    const base = path.join(tmp, location);
    for (const dir of ["processors", "state", "core"]) fs.mkdirSync(path.join(base, dir), { recursive: true });
    const { pathToFileURL } = await import("node:url");
    // Re-export the source modules through the locations the plugin resolves.
    const managerUrl = pathToFileURL(path.join(repoRoot, "src/processors/processor-manager.ts")).href;
    fs.writeFileSync(path.join(base, "processors/processor-manager.js"), `export * from ${JSON.stringify(managerUrl)};`);
    fs.writeFileSync(path.join(base, "state/state-manager.js"), "export class XrayStateManager {}\n");
    fs.writeFileSync(
      path.join(base, "core/features-config.js"),
      `export * from ${JSON.stringify(pathToFileURL(path.join(repoRoot, "src/core/features-config.ts")).href)};`,
    );

    const plugin = await import("../../plugin/plugin-modules.js");
    await plugin.loadXrayComponents();
    const Manager = plugin.getProcessorManager();
    expect(Manager).toBeTruthy();
    expect(plugin.getFeaturesConfigLoader()?.loadConfig().inference_governance).toEqual(governance);

    const { registerAllProcessors, registerAfterPostProcessors } = await import("../../plugin/plugin-helpers.js");
    const manager = new Manager({});
    registerAllProcessors(manager);
    expect(manager.getProcessors().get("codexCompliance")?.priority).toBe(10);
    expect(manager.getProcessors().get("preValidate")?.priority).toBe(20);
    expect(manager.getProcessors().get("coverageAnalysis")?.priority).toBe(5);

    const after = new Manager({});
    registerAfterPostProcessors(after);
    expect(after.getProcessors().get("coverageAnalysis")?.priority).toBe(5);
    expect(after.getProcessors().get("testExecution")?.priority).toBe(15);
  });
});
