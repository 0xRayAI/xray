import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { mkdtempSync, writeFileSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { featuresConfigLoader } from '../../core/features-config.js';

function enableInferenceGovernance(): () => void {
  const loader = featuresConfigLoader as unknown as { featuresPath: string };
  const saved = loader.featuresPath;
  const dir = mkdtempSync(join(tmpdir(), 'xray-gov-enabled-'));
  writeFileSync(join(dir, 'features.json'), JSON.stringify({ inference_governance: { enabled: true } }));
  loader.featuresPath = join(dir, 'features.json');
  featuresConfigLoader.clearCache();
  return () => {
    loader.featuresPath = saved;
    featuresConfigLoader.clearCache();
    rmSync(dir, { recursive: true, force: true });
  };
}

vi.mock('../../mcps/mcp-client.js', () => ({
  mcpClientManager: { callServerTool: vi.fn() },
}));

vi.mock('../../integrations/governance/index.js', () => ({
  getGovernanceIntegration: vi.fn(),
}));

import { GovernanceService } from '../../governance/governance-service.js';
import { mcpClientManager } from '../../mcps/mcp-client.js';
import { getGovernanceIntegration } from '../../integrations/governance/index.js';

function makeTextResponse(decision: string, confidence: string, reasoning: string) {
  return { content: [{ text: `DECISION: ${decision}\nCONFIDENCE: ${confidence}\nREASONING: ${reasoning}` }] };
}

describe('GovernanceService metamorphosis + PHI/TAU wiring', () => {
  let restoreFeatures: (() => void) | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    restoreFeatures = enableInferenceGovernance();
    process.env.XRAY_LOCAL_MODE = 'true';
    (mcpClientManager.callServerTool as ReturnType<typeof vi.fn>).mockResolvedValue(
      makeTextResponse('approve', '0.85', 'ok'),
    );
    (getGovernanceIntegration as ReturnType<typeof vi.fn>).mockReturnValue({
      isAvailable: () => false,
      checkProposal: vi.fn(),
    });
  });

  afterEach(() => { restoreFeatures?.(); });

  it('sets metamorphosisScore on metamorphosis proposals', async () => {
    const service = new GovernanceService();
    const response = await service.govern({
      proposals: [
        {
          id: 'meta-1',
          type: 'metamorphosis',
          title: 'Self-evo tweak',
          description: 'Adjust processor threshold',
          source: 'metamorphosis',
          confidence: 0.8,
        },
      ],
      options: { requireExternalDynamo: false, metamorphosisThreshold: 0.5 },
    });

    expect(response.results[0]?.metamorphosisScore).toBeGreaterThan(0);
  });

  it('applies PHI/TAU moral override from external dynamo vote fields', async () => {
    (getGovernanceIntegration as ReturnType<typeof vi.fn>).mockReturnValue({
      isAvailable: () => true,
      checkProposal: vi.fn().mockResolvedValue({
        vote: 'NO',
        reason: 'Critical moral tension',
        passed: false,
        governanceResponse: { confidence: 0.2 },
        moralTension: 'Critical',
        moralScore: 0.1,
        moralFusion: 0.2,
      }),
    });

    const service = new GovernanceService();
    const response = await service.govern({
      proposals: [
        {
          id: 'p-moral',
          type: 'fix',
          title: 'Risky change',
          description: 'Test moral matrix',
        },
      ],
      options: { requireExternalDynamo: false },
    });

    expect(response.results[0]?.finalDecision).toBe('reject');
    expect(response.results[0]?.moralOverride).toBe('rejected_critical');
  });

  it('does not reject Aligned or Mild tension when moralFusion is absent', async () => {
    for (const tension of ['Aligned', 'Mild'] as const) {
      (getGovernanceIntegration as ReturnType<typeof vi.fn>).mockReturnValue({
        isAvailable: () => true,
        checkProposal: vi.fn().mockResolvedValue({
          vote: 'YES',
          reason: `${tension} without fusion`,
          passed: true,
          governanceResponse: { confidence: 0.9 },
          moralTension: tension,
          moralScore: 0.9,
        }),
      });

      const service = new GovernanceService();
      const response = await service.govern({
        proposals: [
          {
            id: `p-${tension}`,
            type: 'fix',
            title: 'Safe change',
            description: 'Moral tension without fusion',
          },
        ],
        options: { requireExternalDynamo: false },
      });

      expect(response.results[0]?.finalDecision).not.toBe('reject');
      expect(response.results[0]?.moralOverride).not.toBe('rejected_critical');
    }
  });

  it('downgrades an approved metamorphosis proposal below threshold to needs_revision', async () => {
    (mcpClientManager.callServerTool as ReturnType<typeof vi.fn>).mockResolvedValue(
      makeTextResponse('approve', '0.8', 'ok'),
    );

    const service = new GovernanceService();
    const response = await service.govern({
      proposals: [
        {
          id: 'meta-low',
          type: 'metamorphosis',
          title: 'Low score tweak',
          description: 'Should need revision',
          source: 'metamorphosis',
          confidence: 0.2,
        },
      ],
      options: { requireExternalDynamo: false, metamorphosisThreshold: 0.99 },
    });

    expect(response.results[0]?.finalDecision).toBe('needs_revision');
    expect(response.results[0]?.metamorphosisScore).toBeLessThan(0.99);
  });

  it('leaves an all-abstain metamorphosis ballot as abstain', async () => {
    (mcpClientManager.callServerTool as ReturnType<typeof vi.fn>).mockResolvedValue(
      makeTextResponse('abstain', '0.2', 'low confidence'),
    );

    const service = new GovernanceService();
    const response = await service.govern({
      proposals: [
        {
          id: 'meta-abstain',
          type: 'metamorphosis',
          title: 'No vote',
          description: 'Everyone abstains',
          source: 'metamorphosis',
        },
      ],
      options: { requireExternalDynamo: false, metamorphosisThreshold: 0.99 },
    });

    expect(response.results[0]?.finalDecision).toBe('abstain');
  });

  it('does not soften a Critical moral reject when the metamorphosis score is low', async () => {
    (getGovernanceIntegration as ReturnType<typeof vi.fn>).mockReturnValue({
      isAvailable: () => true,
      checkProposal: vi.fn().mockResolvedValue({
        vote: 'NO',
        reason: 'Critical moral tension',
        passed: false,
        governanceResponse: { confidence: 0.2 },
        moralTension: 'Critical',
        moralScore: 0.1,
        moralFusion: 0.2,
      }),
    });

    const service = new GovernanceService();
    const response = await service.govern({
      proposals: [
        {
          id: 'meta-moral',
          type: 'metamorphosis',
          title: 'Risky self change',
          description: 'Must stay rejected',
          source: 'metamorphosis',
        },
      ],
      options: { requireExternalDynamo: false, metamorphosisThreshold: 0.99 },
    });

    expect(response.results[0]?.finalDecision).toBe('reject');
    expect(response.results[0]?.moralOverride).toBe('rejected_critical');
  });

  it('does not soften a unanimous reject when the metamorphosis score is low', async () => {
    (mcpClientManager.callServerTool as ReturnType<typeof vi.fn>).mockResolvedValue(
      makeTextResponse('reject', '0.9', 'no'),
    );

    const service = new GovernanceService();
    const response = await service.govern({
      proposals: [
        {
          id: 'meta-reject',
          type: 'metamorphosis',
          title: 'Rejected tweak',
          description: 'Every vote rejects',
          source: 'metamorphosis',
        },
      ],
      options: { requireExternalDynamo: false, metamorphosisThreshold: 0.99 },
    });

    expect(response.results[0]?.finalDecision).toBe('reject');
  });
});