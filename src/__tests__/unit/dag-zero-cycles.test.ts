import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LeadDevPlan } from '../../nucleus/autonomy-kernel.js';
import type { SynthesisCheckpointState } from '../../nucleus/synthesis.js';
import type { SessionCoordinator } from '../../delegation/session-coordinator.js';

const provider = vi.hoisted(() => ({
  refreshMetaInference: vi.fn(async () => undefined),
  ingestFeedback: vi.fn(),
}));

vi.mock('../../memory-routing/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../memory-routing/index.js')>();
  return { ...actual, getMemoryRoutingProvider: async () => provider };
});

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const nucleusLoaders = {
  'lead-dev-plan-persistence': () => import('../../nucleus/lead-dev-plan-persistence.js'),
  'pending-delegations': () => import('../../nucleus/pending-delegations.js'),
  'spawn-plan-resolution': () => import('../../nucleus/spawn-plan-resolution.js'),
  'synthesis-completion': () => import('../../nucleus/synthesis-completion.js'),
  'user-aside': () => import('../../nucleus/user-aside.js'),
};

const sessionLoaders = {
  'session-cleanup-manager': () => import('../../session/session-cleanup-manager.js'),
  'session-monitor': () => import('../../session/session-monitor.js'),
};

function makePlan(): LeadDevPlan {
  return {
    active: true,
    rules: [],
    codexTerms: [],
    description: 'cycle regression plan',
    complexity: 10,
    requiresPhasedPlan: false,
    recommendedStrategy: 'sequential',
    mandatoryConsults: [],
    phases: [
      {
        id: 'phase-1',
        name: 'Implementation',
        goal: 'ship',
        definitionOfDone: 'done',
        todos: [
          { id: '1.1', task: 'implement first change', subagent: 'backend-engineer', status: 'pending' },
          { id: '1.2', task: 'implement second change', subagent: 'backend-engineer', status: 'pending' },
        ],
      },
    ],
    testProtocol: { perSuiteFirst: true, fullSuiteGate: true, hint: '' },
  };
}

async function loadNucleus() {
  return {
    persistence: await nucleusLoaders['lead-dev-plan-persistence'](),
    pending: await nucleusLoaders['pending-delegations'](),
    spawn: await nucleusLoaders['spawn-plan-resolution'](),
    completion: await nucleusLoaders['synthesis-completion'](),
    aside: await nucleusLoaders['user-aside'](),
  };
}

describe('DAG cycles regression (#1489)', () => {
  let tmp: string;
  let originalCwd: string;
  const cleanups: Array<() => void> = [];

  beforeEach(() => {
    originalCwd = process.cwd();
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xray-dag-zero-'));
    fs.mkdirSync(path.join(tmp, '.xray', 'state'), { recursive: true });
    fs.writeFileSync(
      path.join(tmp, '.xray', 'features.json'),
      JSON.stringify({
        multi_agent_orchestration: {
          enabled: true,
          lead_dev_mode: true,
          auto_chain_delegations: true,
          confer_on_synthesis: true,
          user_asides: { enabled: true },
        },
        synthesis: { enabled: true, every_n_gates: 1, every_n_turns: 0, every_n_todos_completed: 0 },
      }),
    );
    process.chdir(tmp);
    vi.resetModules();
    provider.refreshMetaInference.mockClear();
    provider.ingestFeedback.mockClear();
  });

  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    process.chdir(originalCwd);
    fs.rmSync(tmp, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('keeps the repository import graph and its baseline free of cycles', () => {
    const result = spawnSync(process.execPath, [path.join(repoRoot, 'scripts/check-layer-dag.mjs')], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toContain('upward=0 (new=0) cycles=0 (new=0)');
    const baseline = JSON.parse(fs.readFileSync(path.join(repoRoot, 'scripts/layer-dag-allowlist.json'), 'utf8'));
    expect(baseline.cycles).toEqual([]);
    expect(baseline.highWater.cycles).toBe(0);
  });

  it.each(Object.keys(nucleusLoaders) as Array<keyof typeof nucleusLoaders>)(
    'initializes and collaborates when nucleus starts at %s',
    async (entry) => {
      await nucleusLoaders[entry]();
      const { persistence, pending, spawn, completion, aside } = await loadNucleus();

      for (const mod of [persistence, pending, spawn, completion, aside]) {
        const values = Object.values(mod);
        expect(values.length).toBeGreaterThan(0);
        for (const value of values) expect(value).toBeDefined();
      }
      expect(pending.DEFAULT_PENDING_TTL_MS).toBe(4 * 60 * 60 * 1000);

      persistence.savePersistedLeadDevPlan({ ...makePlan(), persistedAt: new Date().toISOString() }, tmp);
      expect(spawn.resolveSpawnPlan({}, tmp).source).toBe('main');
      expect(spawn.hasValidSpawnPlanContext(tmp)).toBe(true);

      const delegations = pending.recordDeferredDelegations(
        'sess-1',
        [{ taskId: '1.1', agent: 'backend-engineer', description: 'implement first change' }],
        tmp,
      );
      expect(delegations).toHaveLength(1);
      expect(pending.loadPendingDelegationsState(tmp)?.ttlMs).toBe(pending.DEFAULT_PENDING_TTL_MS);
      expect(pending.satisfyDelegation({ delegationId: delegations[0]!.id }, tmp).satisfied).toHaveLength(1);
      expect(persistence.allPlanTodos(persistence.loadPersistedLeadDevPlan(tmp)!)[0]?.status).toBe('in_progress');

      expect(persistence.markTodoInProgressOnSpawn({ planTodoId: '1.1' }, tmp, 'sess-1')).toBe('1.1');

      const now = new Date().toISOString();
      const built = aside.buildUserAsidePlan(
        'parallel',
        'Parallel',
        'Parallel work',
        [{ description: 'aside task', type: 'implement' }],
        20,
        tmp,
      );
      expect(built).not.toBeNull();
      aside.saveUserAside({ ...built!, persistedAt: now }, tmp);
      aside.setActiveAsideId('parallel', tmp, 'sess-1');

      const active = aside.loadUserAside('parallel', tmp)!;
      const asideTodos = active.plan.phases.flatMap((phase) => phase.todos);
      expect(asideTodos.length).toBeGreaterThan(0);
      expect(aside.getNextAsideTodo(active)?.id).toBe(asideTodos[0]!.id);
      expect(spawn.resolveSpawnPlan({ planTodoId: asideTodos[0]!.id }, tmp, 'sess-1').source).toBe('aside');
      expect(spawn.hasValidSpawnPlanContext(tmp, 'sess-1')).toBe(true);

      for (const todo of asideTodos) {
        expect(persistence.updatePlanTodoStatus(todo.id, 'completed', tmp, 'sess-1')).toBe(true);
      }
      expect(aside.loadUserAside('parallel', tmp)?.status).toBe('completed');
      expect(spawn.resolveSpawnPlan({}, tmp, 'sess-1').source).toBe('main');

      const done = persistence.loadPersistedLeadDevPlan(tmp)!;
      for (const todo of persistence.allPlanTodos(done)) todo.status = 'completed';
      persistence.savePersistedLeadDevPlan(
        { ...done, persistedAt: new Date(Date.now() - pending.DEFAULT_PENDING_TTL_MS - 1000).toISOString() },
        tmp,
      );
      expect(spawn.hasValidSpawnPlanContext(tmp)).toBe(false);

      const kernel = await import('../../nucleus/autonomy-kernel.js');
      const synthesisPlan = kernel.buildSynthesisCheckpointPlan('gate threshold');
      expect(synthesisPlan).not.toBeNull();
      const checkpoint: SynthesisCheckpointState = {
        version: 1,
        sessionId: 'sess-1',
        slicesSinceLastSynthesis: {} as SynthesisCheckpointState['slicesSinceLastSynthesis'],
        lifetimeSlices: {} as SynthesisCheckpointState['lifetimeSlices'],
        synthesisDue: false,
        dueReason: null,
        lastSynthesisAt: null,
        lastSliceAt: now,
        synthesisCount: 3,
      };
      await completion.runSynthesisCheckpointSideEffects(tmp, 'sess-1', synthesisPlan!, checkpoint);
      expect(provider.refreshMetaInference).toHaveBeenCalledTimes(1);
      expect(provider.ingestFeedback).toHaveBeenCalledWith(
        expect.objectContaining({ sessionId: 'sess-1', taskId: 'synthesis-checkpoint-3', success: true }),
      );
    },
  );

  it('runs synthesis side effects when the last consult todo completes', async () => {
    const persistence = await nucleusLoaders['lead-dev-plan-persistence']();
    const kernel = await import('../../nucleus/autonomy-kernel.js');
    const synthesis = await import('../../nucleus/synthesis.js');
    const receipts = await import('../../nucleus/synthesis-consult-receipt.js');
    const sessionId = 'dag-synthesis';

    synthesis.recordExecutionSlice('gate', { projectRoot: tmp, sessionId });
    const plan = kernel.buildSynthesisCheckpointPlan('gate threshold')!;
    persistence.savePersistedLeadDevPlan({ ...plan, persistedAt: new Date().toISOString(), sessionId }, tmp);
    const consults = persistence.getSynthesisConsultTodos(plan);
    expect(consults.length).toBeGreaterThan(0);
    for (const todo of consults) {
      receipts.writeSynthesisConsultReceipt(
        todo.id,
        { sessionId, subagent: todo.subagent, verdict: 'PASS', topRisks: [], hardeningNote: 'fixture receipt' },
        tmp,
      );
      expect(persistence.updatePlanTodoStatus(todo.id, 'completed', tmp)).toBe(true);
    }

    await vi.waitFor(() => {
      expect(provider.ingestFeedback).toHaveBeenCalledWith(expect.objectContaining({ sessionId }));
    });
    expect(provider.refreshMetaInference).toHaveBeenCalled();
    expect(synthesis.isSynthesisCheckpointDue(tmp, sessionId)).toBe(false);
  });

  it.each(Object.keys(sessionLoaders) as Array<keyof typeof sessionLoaders>)(
    'monitors and cleans up sessions when starting at %s',
    async (entry) => {
      await sessionLoaders[entry]();
      const { createSessionCleanupManager } = await sessionLoaders['session-cleanup-manager']();
      const { createSessionMonitor } = await sessionLoaders['session-monitor']();
      const { XrayStateManager } = await import('../../state/state-manager.js');
      const state = new XrayStateManager(undefined, false);

      const coordinator = {
        getSessionStatus: () => ({ active: true, agentCount: 2 }),
        getCommunications: () => [],
        getSharedContext: () => ({}),
      } as unknown as SessionCoordinator;

      // Mirror boot order: the monitor starts first and receives the cleanup manager afterwards.
      const monitor = createSessionMonitor(state, coordinator, undefined as never);
      const cleanup = createSessionCleanupManager(state, { enableAutoCleanup: false }, monitor);
      (monitor as unknown as { cleanupManager: typeof cleanup }).cleanupManager = cleanup;
      cleanups.push(() => {
        cleanup.shutdown();
        monitor.shutdown();
      });

      cleanup.registerSession('manual');
      cleanup.registerSession('expired');
      cleanup.registerSession('emergency');
      for (const id of ['manual', 'expired', 'emergency']) {
        monitor.registerSession(id);
        state.set(`session:${id}`, { id });
      }
      cleanup.updateMetadata('manual', { memoryUsage: 4096, agentCount: 5 });

      const health = await monitor.performHealthCheck('manual');
      expect(health.memoryUsage).toBe(4096);
      expect(health.activeAgents).toBe(5);
      expect(monitor.collectMetrics('manual')?.memoryUsage).toBe(4096);

      const unregister = vi.spyOn(monitor, 'unregisterSession');
      expect(await cleanup.manualCleanup('manual', 'done')).toBe(true);
      expect(unregister).toHaveBeenCalledWith('manual');
      expect(monitor.getHealthStatus('manual')).toBeNull();
      expect(cleanup.getSessionMetadata('manual')).toBeUndefined();
      expect(state.get('session:manual')).toBeFalsy();

      cleanup.updateMetadata('expired', { createdAt: Date.now() - 48 * 60 * 60 * 1000 });
      const expired = await cleanup.performCleanup();
      expect(expired.sessionsExpired).toBe(1);
      expect(expired.errors).toEqual([]);
      expect(monitor.getHealthStatus('expired')).toBeNull();

      const emergency = await cleanup.emergencyCleanup();
      expect(emergency.sessionsCleaned).toBe(1);
      expect(monitor.getHealthStatus('emergency')).toBeNull();
      expect(cleanup.listSessions()).toEqual([]);
    },
  );
});
