/**
 * Todo-level lead-dev plan persistence — spawn gate survives beyond 4h mtime
 * while outstanding todos remain. SSOT for plan todo status sync.
 */

import * as fs from 'fs';
import * as path from 'path';
import type { LeadDevTodo } from './autonomy-kernel.js';
import {
  leadDevPlanStatePath,
  isProtectedSynthesisRealignmentPlan,
  isLeadDevPlanStale,
  loadPersistedLeadDevPlan,
  savePersistedLeadDevPlan,
  getNextRequiredTodo,
  isSynthesisRealignmentPlan,
  getSynthesisConsultTodos,
  areSynthesisConsultTodosComplete,
  type PersistedLeadDevPlan,
} from './lead-dev-plan-shared.js';
import {
  completeSynthesisCheckpoint,
  getSynthesisCheckpointSessionId,
  isSynthesisCheckpointDue,
  recordExecutionSlice,
} from './synthesis.js';
import {
  consultVerdictBlocksCompletion,
  hasValidSynthesisConsultReceipt,
  isSynthesisConsultTodoId,
  loadSynthesisConsultReceipt,
} from './synthesis-consult-receipt.js';
import { resolveSpawnPlan } from './spawn-plan-resolution.js';
import {
  isAsideActiveForSession,
  isUserAsideTodoId,
  isUserAsidesEnabled,
  parseAsideIdFromTodoId,
  findAsideContainingTodo,
  updateUserAsideTodoStatus,
} from './user-aside.js';

export {
  DEFAULT_PLAN_STALE_MS,
  leadDevPlanStatePath,
  loadLeadDevPlanStaleMs,
  isProtectedSynthesisRealignmentPlan,
  isLeadDevPlanStale,
  loadPersistedLeadDevPlan,
  savePersistedLeadDevPlan,
  allPlanTodos,
  getOutstandingTodos,
  getNextRequiredTodo,
  hasValidLeadDevPlanForSpawn,
  isSynthesisRealignmentPlan,
  getSynthesisConsultTodos,
  areSynthesisConsultTodosComplete,
} from './lead-dev-plan-shared.js';
export type { PersistedLeadDevPlan } from './lead-dev-plan-shared.js';

export interface SpawnTodoValidation {
  valid: boolean;
  reason?: string;
  gate?: string;
  hint?: Record<string, unknown>;
  expectedTodoId?: string | null;
}

export const DEFAULT_PLAN_ARCHIVE_MARKER_MS = 24 * 60 * 60 * 1000;

export function loadLeadDevPlanArchiveMarkerMs(projectRoot = process.cwd()): number {
  const featuresPath = path.join(projectRoot, '.xray', 'features.json');
  if (!fs.existsSync(featuresPath)) return DEFAULT_PLAN_ARCHIVE_MARKER_MS;
  try {
    const data = JSON.parse(fs.readFileSync(featuresPath, 'utf8')) as {
      multi_agent_orchestration?: { plan_archive_marker_hours?: number };
    };
    const hours = data.multi_agent_orchestration?.plan_archive_marker_hours;
    if (typeof hours === 'number' && hours > 0) {
      return hours * 60 * 60 * 1000;
    }
  } catch {
    /* keep default */
  }
  return DEFAULT_PLAN_ARCHIVE_MARKER_MS;
}

export function archiveStaleLeadDevPlan(
  projectRoot = process.cwd(),
): { archived: boolean; archivePath?: string; reason?: string } {
  const plan = loadPersistedLeadDevPlan(projectRoot);
  if (!plan) {
    return { archived: false };
  }
  if (isProtectedSynthesisRealignmentPlan(plan)) {
    return { archived: false, reason: 'synthesis-realignment-active' };
  }
  if (!isLeadDevPlanStale(plan, projectRoot)) {
    return { archived: false };
  }

  const stateDir = path.dirname(leadDevPlanStatePath(projectRoot));
  fs.mkdirSync(stateDir, { recursive: true });
  const archivePath = path.join(
    stateDir,
    `lead-dev-plan.archived-${Date.now()}.json`,
  );
  const payload = {
    ...plan,
    active: false,
    archivedAt: new Date().toISOString(),
    archiveReason: 'stale-unstarted-todos',
  };
  fs.writeFileSync(archivePath, JSON.stringify(payload, null, 2));
  fs.unlinkSync(leadDevPlanStatePath(projectRoot));
  return { archived: true, archivePath, reason: 'stale-unstarted-todos' };
}

/** Recent stale archival — keeps spawn-plan-stale gate after session-start cleanup. */
export function findRecentStalePlanArchive(
  projectRoot = process.cwd(),
  maxAgeMs = loadLeadDevPlanArchiveMarkerMs(projectRoot),
): { archivePath: string; archivedAt: string } | null {
  const stateDir = path.join(projectRoot, '.xray', 'state');
  if (!fs.existsSync(stateDir)) return null;

  const candidates = fs
    .readdirSync(stateDir)
    .filter((name) => name.startsWith('lead-dev-plan.archived-') && name.endsWith('.json'))
    .map((name) => {
      const archivePath = path.join(stateDir, name);
      return { archivePath, mtimeMs: fs.statSync(archivePath).mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  for (const candidate of candidates) {
    try {
      const data = JSON.parse(
        fs.readFileSync(candidate.archivePath, 'utf8'),
      ) as { archiveReason?: string; archivedAt?: string };
      if (data.archiveReason !== 'stale-unstarted-todos') continue;
      const archivedAtMs = data.archivedAt
        ? new Date(data.archivedAt).getTime()
        : candidate.mtimeMs;
      if (!Number.isFinite(archivedAtMs)) continue;
      if (Date.now() - archivedAtMs > maxAgeMs) continue;
      return {
        archivePath: candidate.archivePath,
        archivedAt: data.archivedAt ?? new Date(archivedAtMs).toISOString(),
      };
    } catch {
      /* skip corrupt archive */
    }
  }
  return null;
}

function shouldRecordGeneralTodoSlice(
  plan: PersistedLeadDevPlan,
  todoId: string,
): boolean {
  if (!isSynthesisRealignmentPlan(plan)) return true;
  const consultIds = new Set(getSynthesisConsultTodos(plan).map((t) => t.id));
  return !consultIds.has(todoId);
}

function tryCompleteSynthesisCheckpointAfterTodo(
  projectRoot: string,
  sessionId?: string | null,
): void {
  const sid = sessionId ?? getSynthesisCheckpointSessionId(projectRoot);
  if (!sid || !isSynthesisCheckpointDue(projectRoot, sid)) return;

  const plan = loadPersistedLeadDevPlan(projectRoot);
  if (!plan || !isSynthesisRealignmentPlan(plan)) return;
  if (!areSynthesisConsultTodosComplete(plan)) return;

  const completed = completeSynthesisCheckpoint(projectRoot, sid);
  if (completed) {
    void import('./synthesis-completion.js').then(({ runSynthesisCheckpointSideEffects }) =>
      runSynthesisCheckpointSideEffects(projectRoot, sid, plan, completed),
    );
  }
}

export function updatePlanTodoStatus(
  todoId: string,
  status: LeadDevTodo['status'],
  projectRoot = process.cwd(),
  sessionId?: string | null,
): boolean {
  if (isUserAsidesEnabled(projectRoot) && isUserAsideTodoId(todoId)) {
    return updateUserAsideTodoStatus(todoId, status, projectRoot, sessionId);
  }

  const plan = loadPersistedLeadDevPlan(projectRoot);
  if (!plan) return false;

  let targetTodo: LeadDevTodo | undefined;
  for (const phase of plan.phases) {
    for (const todo of phase.todos) {
      if (todo.id === todoId) {
        targetTodo = todo;
        break;
      }
    }
    if (targetTodo) break;
  }

  if (status === 'completed' && isSynthesisConsultTodoId(todoId)) {
    const receiptExpected: { sessionId?: string | null; subagent?: string; cycleId?: string } = {};
    if (plan.sessionId !== undefined) receiptExpected.sessionId = plan.sessionId;
    if (targetTodo?.subagent) receiptExpected.subagent = targetTodo.subagent;
    if (plan.consultCycleId) receiptExpected.cycleId = plan.consultCycleId;
    if (!hasValidSynthesisConsultReceipt(todoId, projectRoot, receiptExpected)) {
      return false;
    }
    const receipt = loadSynthesisConsultReceipt(todoId, projectRoot);
    if (consultVerdictBlocksCompletion(receipt?.verdict)) {
      return false;
    }
  }

  let updated = false;
  for (const phase of plan.phases) {
    for (const todo of phase.todos) {
      if (todo.id === todoId) {
        todo.status = status;
        updated = true;
      }
    }
  }
  if (updated) {
    savePersistedLeadDevPlan(plan, projectRoot);
    if (status === 'completed') {
      if (shouldRecordGeneralTodoSlice(plan, todoId)) {
        const sid = plan.sessionId ?? getSynthesisCheckpointSessionId(projectRoot);
        if (sid) {
          recordExecutionSlice('todo_completed', { projectRoot, sessionId: sid });
        }
      }
      tryCompleteSynthesisCheckpointAfterTodo(projectRoot, plan.sessionId);
    }
  }
  return updated;
}

export function bindPlanToSession(
  sessionId: string,
  projectRoot = process.cwd(),
): PersistedLeadDevPlan | null {
  const plan = loadPersistedLeadDevPlan(projectRoot);
  if (!plan) return null;
  const generation = (plan.planGeneration ?? 0) + 1;
  const next: PersistedLeadDevPlan = {
    ...plan,
    sessionId,
    planGeneration: generation,
    persistedAt: new Date().toISOString(),
  };
  savePersistedLeadDevPlan(next, projectRoot);
  return next;
}

function normalizeAgent(agent: string): string {
  const key = agent.toLowerCase().trim();
  const aliases: Record<string, string> = {
    'bug-triage-specialist': 'bug-triage',
    'code-reviewer': 'code-review',
  };
  return aliases[key] ?? key;
}

function agentsAlign(expected: string, actual: string): boolean {
  const e = normalizeAgent(expected);
  const a = normalizeAgent(actual);
  return e === a || e.includes(a) || a.includes(e);
}

export interface SpawnToolInput {
  prompt?: string;
  description?: string;
  task?: string;
  subagent_type?: string;
  agent?: string;
  delegationId?: string;
  planTodoId?: string;
}

export function validateSpawnMatchesTodo(
  toolInput: SpawnToolInput,
  projectRoot = process.cwd(),
  expectedTodo?: LeadDevTodo | null,
  sessionId?: string | null,
): SpawnTodoValidation {
  const explicitTodo = toolInput.planTodoId;
  if (
    explicitTodo &&
    isUserAsideTodoId(explicitTodo) &&
    isUserAsidesEnabled(projectRoot)
  ) {
    const parsedId = parseAsideIdFromTodoId(explicitTodo);
    const targetAside = parsedId
      ? findAsideContainingTodo(explicitTodo, projectRoot, parsedId)
      : null;
    if (targetAside && !isAsideActiveForSession(targetAside.id, projectRoot, sessionId)) {
      return {
        valid: false,
        reason: `Aside \`${targetAside.id}\` is not active for this session`,
        gate: 'aside-session-mismatch',
        expectedTodoId: explicitTodo,
        hint: {
          tool: 'orchestrate-task',
          userAsideId: targetAside.id,
          track: 'user-aside',
        },
      };
    }
  }

  const resolved = isUserAsidesEnabled(projectRoot)
    ? resolveSpawnPlan(toolInput, projectRoot, sessionId)
    : { source: 'main' as const, plan: loadPersistedLeadDevPlan(projectRoot) };

  const plan = resolved.plan;
  const nextTodo = expectedTodo ?? (plan ? getNextRequiredTodo(plan) : null);

  if (!nextTodo) {
    return { valid: true };
  }

  const prompt = String(
    toolInput.prompt || toolInput.description || toolInput.task || '',
  ).toLowerCase();
  const subagent = String(toolInput.subagent_type || toolInput.agent || '');
  const explicitMatch = toolInput.planTodoId || toolInput.delegationId;

  if (explicitMatch && explicitMatch === nextTodo.id) {
    return { valid: true, expectedTodoId: nextTodo.id };
  }

  if (prompt.includes(nextTodo.id.toLowerCase())) {
    return { valid: true, expectedTodoId: nextTodo.id };
  }

  if (prompt.includes(nextTodo.task.toLowerCase().slice(0, 30))) {
    return { valid: true, expectedTodoId: nextTodo.id };
  }

  if (subagent && agentsAlign(nextTodo.subagent, subagent) && prompt.length > 20) {
    return { valid: true, expectedTodoId: nextTodo.id };
  }

  const hint: Record<string, unknown> = {
    tool: 'Task',
    subagent_type: nextTodo.subagent,
    planTodoId: nextTodo.id,
    description:
      `Lead-dev todo ${nextTodo.id}: ${nextTodo.task}. ` +
      `Include plan todo id in Task prompt.`,
  };
  if (resolved.source === 'aside' && resolved.asideId) {
    hint.asideId = resolved.asideId;
    hint.track = 'user-aside';
    if (resolved.worktree) hint.worktree = resolved.worktree;
    if (resolved.branch) hint.branch = resolved.branch;
  }

  return {
    valid: false,
    reason:
      resolved.source === 'aside'
        ? `Spawn must target aside todo ${nextTodo.id} (aside ${resolved.asideId}) before other work`
        : `Spawn must target plan todo ${nextTodo.id} before other work`,
    gate: resolved.source === 'aside' ? 'aside-spawn-todo' : 'spawn-todo-persistence',
    expectedTodoId: nextTodo.id,
    hint,
  };
}

export function markTodoInProgressOnSpawn(
  toolInput: SpawnToolInput,
  projectRoot = process.cwd(),
  sessionId?: string | null,
): string | null {
  const resolved = isUserAsidesEnabled(projectRoot)
    ? resolveSpawnPlan(toolInput, projectRoot, sessionId)
    : { source: 'main' as const, plan: loadPersistedLeadDevPlan(projectRoot) };
  if (!resolved.plan) return null;

  const validation = validateSpawnMatchesTodo(toolInput, projectRoot, undefined, sessionId);
  if (!validation.valid || !validation.expectedTodoId) return null;

  updatePlanTodoStatus(validation.expectedTodoId, 'in_progress', projectRoot);
  return validation.expectedTodoId;
}