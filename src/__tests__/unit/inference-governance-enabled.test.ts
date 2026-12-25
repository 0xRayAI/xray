import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

vi.mock('../../core/framework-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../core/framework-logger.js')>();
  return {
    ...actual,
    frameworkLogger: { log: vi.fn().mockResolvedValue(undefined) },
  };
});

vi.mock('../../mcps/mcp-client.js', () => ({
  mcpClientManager: { callServerTool: vi.fn() },
}));

vi.mock('../../mcps/in-process-skill-registry.js', () => ({
  callInProcessSkill: vi.fn().mockResolvedValue({
    content: [{ text: 'DECISION: approve\nCONFIDENCE: 0.85\nREASONING: ok' }],
  }),
}));

vi.mock('../../integrations/governance/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../integrations/governance/index.js')>();
  return {
    ...actual,
    getGovernanceIntegration: vi.fn(),
  };
});

vi.mock('../../nucleus/govern-http.js', () => ({
  handleGovernRequest: vi.fn(),
}));

import { GovernanceService } from '../../governance/governance-service.js';
import { getGovernanceIntegration } from '../../integrations/governance/index.js';
import { featuresConfigLoader, type InferenceGovernanceConfig } from '../../core/features-config.js';
import { mcpClientManager } from '../../mcps/mcp-client.js';
import { SelfProposalEngine } from '../../postprocessor/metamorphosis/SelfProposalEngine.js';
import { handleGovernRequest } from '../../nucleus/govern-http.js';
import { InferenceGovernanceIntegration } from '../../integrations/governance/index.js';
import type { InferenceProposal } from '../../inference/inference-cycle.js';
import { readFileSync } from 'fs';

const proposals = [
  { id: 'p1', type: 'fix' as const, title: 'Fix the gate', description: 'Close the fail-open governance switch' },
];

function stubGovernance(block: InferenceGovernanceConfig | undefined) {
  vi.spyOn(featuresConfigLoader, 'loadConfig').mockReturnValue({
    inference_governance: block,
  } as ReturnType<typeof featuresConfigLoader.loadConfig>);
}

describe('#1484 inference_governance.enabled unification', () => {
  let service: GovernanceService;
  let mockIntegration: { isAvailable: ReturnType<typeof vi.fn>; checkProposal: ReturnType<typeof vi.fn> };
  const previousLocal = process.env.XRAY_LOCAL_MODE;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.XRAY_LOCAL_MODE;
    (mcpClientManager.callServerTool as ReturnType<typeof vi.fn>).mockResolvedValue({
      content: [{ text: 'DECISION: approve\nCONFIDENCE: 0.85\nREASONING: ok' }],
    });
    mockIntegration = {
      isAvailable: vi.fn().mockReturnValue(true),
      checkProposal: vi.fn().mockResolvedValue({
        vote: 'YES',
        reason: 'Approved',
        passed: true,
        governanceResponse: { confidence: 0.9 },
      }),
    };
    (getGovernanceIntegration as ReturnType<typeof vi.fn>).mockReturnValue(mockIntegration);
    service = new GovernanceService();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (previousLocal === undefined) delete process.env.XRAY_LOCAL_MODE;
    else process.env.XRAY_LOCAL_MODE = previousLocal;
  });

  it('shipped features.json keeps inference_governance.enabled false', () => {
    const shipped = JSON.parse(readFileSync('xray/features.json', 'utf8'));
    const worn = JSON.parse(readFileSync('.xray/features.json', 'utf8'));
    expect(shipped.inference_governance.enabled).toBe(false);
    expect(worn.inference_governance.enabled).toBe(false);
  });

  it('enabled false makes zero outbound Dynamo calls even when the client is available', async () => {
    stubGovernance({ enabled: false });
    await service.govern({ proposals });
    expect(mockIntegration.checkProposal).not.toHaveBeenCalled();
  });

  it('enabled false ignores an explicit requireExternalDynamo true', async () => {
    stubGovernance({ enabled: false });
    await service.govern({ proposals, options: { requireExternalDynamo: true } });
    expect(mockIntegration.checkProposal).not.toHaveBeenCalled();
  });

  it('enabled true fails closed when required external Dynamo is unreachable', async () => {
    stubGovernance({ enabled: true });
    mockIntegration.isAvailable.mockReturnValue(false);
    await expect(service.govern({ proposals })).rejects.toThrow(
      'Dynamo Solar SSOT is required but InferenceGovernanceIntegration is not available',
    );
    expect(mockIntegration.checkProposal).not.toHaveBeenCalled();
  });

  it('enabled true calls external Dynamo when the client is available', async () => {
    stubGovernance({ enabled: true });
    await service.govern({ proposals });
    expect(mockIntegration.checkProposal).toHaveBeenCalledTimes(1);
  });

  it('SelfProposalEngine does not hardcode requireExternalDynamo true', async () => {
    const tmpLogPath = join(tmpdir(), `self-proposal-1484-${Date.now()}.log`);
    const tmpProjectRoot = join(tmpdir(), `self-proposal-1484-root-${Date.now()}`);
    const engine = new SelfProposalEngine({
      maxProposalsPerHour: 10,
      circuitBreakerThreshold: 3,
      activityLogPath: tmpLogPath,
      projectRoot: tmpProjectRoot,
    });
    const ts = new Date().toISOString();
    const lines = Array(6)
      .fill(null)
      .map(() => `${ts} [job-test] [trace.1] [postprocessor] deploy-failed - ERROR`)
      .join('\n');
    await fs.writeFile(tmpLogPath, lines);
    (handleGovernRequest as ReturnType<typeof vi.fn>).mockResolvedValue({
      results: [{ finalDecision: 'reject', metamorphosisScore: 0.1 }],
    });

    await engine.onPhase('monitoring-complete', {});

    expect(handleGovernRequest).toHaveBeenCalledTimes(1);
    const call = (handleGovernRequest as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(call.options.requireExternalDynamo).toBeUndefined();
    await fs.unlink(tmpLogPath).catch(() => undefined);
    await fs.rm(tmpProjectRoot, { recursive: true, force: true }).catch(() => undefined);
  });

  it('empty-review evaluate_governance payload includes one UNREVIEWED review', async () => {
    const integration = new InferenceGovernanceIntegration();
    const evaluateGovernance = vi.fn().mockResolvedValue({
      recommendation: 'NEEDS_REVISION',
      voteWeight: 1,
      confidence: 0.7,
      reasons: [],
    });
    (integration as unknown as { client: unknown }).client = {
      evaluateGovernance,
      governWithSolar: vi.fn(),
      getStats: vi.fn().mockReturnValue({}),
    };
    (integration as unknown as { _status: string })._status = 'initialized';

    const proposal: InferenceProposal = {
      id: 'fix-1',
      type: 'fix',
      title: 'Fix the empty review payload',
      description: 'Technical proposal with no agent reviews attached',
      evidence: [],
      confidence: 0.8,
      source: 'test',
      status: 'pending',
    };
    await integration.checkProposal(proposal);

    expect(evaluateGovernance).toHaveBeenCalledTimes(1);
    const payload = evaluateGovernance.mock.calls[0][0] as { agentReviews: string[] };
    expect(payload.agentReviews.length).toBeGreaterThanOrEqual(1);
    expect(payload.agentReviews.some((review) => review.includes('UNREVIEWED'))).toBe(true);
  });

  it('keeps Dynamo Witness record-only and outside the governance vote', () => {
    const serviceSrc = readFileSync('src/governance/governance-service.ts', 'utf8');
    const engineSrc = readFileSync('src/postprocessor/metamorphosis/SelfProposalEngine.ts', 'utf8');
    const witnessSrc = readFileSync('src/cli/commands/witness.ts', 'utf8');
    expect(serviceSrc).not.toMatch(/witness/i);
    expect(engineSrc).not.toMatch(/witness/i);
    expect(witnessSrc).toMatch(/record-only/);
    expect(witnessSrc).not.toMatch(/finalDecision/);
  });
});
