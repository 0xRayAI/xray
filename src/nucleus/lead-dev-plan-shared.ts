/**
 * Shared lead-dev plan storage and todo helpers.
 * Leaf module: must not depend on plan updates, delegation, spawn resolution, or user asides.
 */

import * as fs from 'fs';
import * as path from 'path';
import type { LeadDevPlan, LeadDevTodo } from './autonomy-kernel.js';
import { SYNTHESIS_REALIGNMENT_PHASE_ID } from './autonomy-kernel.js';

export const DEFAULT_PENDING_TTL_MS = 4 * 60 * 60 * 1000;

export interface PersistedLeadDevPlan extends LeadDevPlan {
  persistedAt?: string;
  sessionId?: string;
  planGeneration?: number;
}

export const DEFAULT_PLAN_STALE_MS = 8 * 60 * 60 * 1000;

export function leadDevPlanStatePath(projectRoot = process.cwd()): string {
  return path.join(projectRoot, '.xray', 'state', 'lead-dev-plan.json');
}

export function loadLeadDevPlanStaleMs(projectRoot = process.cwd()): number {
  const featuresPath = path.join(projectRoot, '.xray', 'features.json');
  if (!fs.existsSync(featuresPath)) return DEFAULT_PLAN_STALE_MS;
  try {
    const data = JSON.parse(fs.readFileSync(featuresPath, 'utf8')) as {
      multi_agent_orchestration?: { plan_stale_hours?: number };
    };
    const hours = data.multi_agent_orchestration?.plan_stale_hours;
    if (typeof hours === 'number' && hours > 0) {
      return hours * 60 * 60 * 1000;
    }
  } catch {
    /* keep default */
  }
  return DEFAULT_PLAN_STALE_MS;
}

function planAgeMs(plan: PersistedLeadDevPlan, projectRoot: string): number {
  const persistedAt = plan.persistedAt;
  if (persistedAt) {
    const age = Date.now() - new Date(persistedAt).getTime();
    if (Number.isFinite(age)) return age;
  }
  try {
    const stat = fs.statSync(leadDevPlanStatePath(projectRoot));
    return Date.now() - stat.mtimeMs;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

/**
 * Mandatory synthesis consults (s.1–s.3) must stay spawnable until complete —
 * never treat an active realignment plan as stale while consult todos remain.
 */
export function isProtectedSynthesisRealignmentPlan(
  plan: PersistedLeadDevPlan,
): boolean {
  return isSynthesisRealignmentPlan(plan) && !areSynthesisConsultTodosComplete(plan);
}

/**
 * Stale when every outstanding todo is still pending and plan age exceeds TTL.
 * In-progress or completed todos imply active work — plan stays valid.
 */
export function isLeadDevPlanStale(
  plan: PersistedLeadDevPlan,
  projectRoot = process.cwd(),
): boolean {
  if (!plan.active) return false;
  if (isProtectedSynthesisRealignmentPlan(plan)) return false;
  const outstanding = getOutstandingTodos(plan);
  if (outstanding.length === 0) return false;
  const allStillPending = outstanding.every((t) => t.status === 'pending');
  if (!allStillPending) return false;
  return planAgeMs(plan, projectRoot) > loadLeadDevPlanStaleMs(projectRoot);
}

export function loadPersistedLeadDevPlan(
  projectRoot = process.cwd(),
): PersistedLeadDevPlan | null {
  const planPath = leadDevPlanStatePath(projectRoot);
  if (!fs.existsSync(planPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(planPath, 'utf8')) as PersistedLeadDevPlan;
  } catch {
    return null;
  }
}

export function savePersistedLeadDevPlan(
  plan: PersistedLeadDevPlan,
  projectRoot = process.cwd(),
): string {
  const planPath = leadDevPlanStatePath(projectRoot);
  fs.mkdirSync(path.dirname(planPath), { recursive: true });
  fs.writeFileSync(planPath, JSON.stringify(plan, null, 2));
  return planPath;
}

export function allPlanTodos(plan: PersistedLeadDevPlan): LeadDevTodo[] {
  return (plan.phases ?? []).flatMap((p) => p.todos ?? []);
}

export function getOutstandingTodos(plan: PersistedLeadDevPlan): LeadDevTodo[] {
  return allPlanTodos(plan).filter(
    (t) => t.status === 'pending' || t.status === 'in_progress',
  );
}

/** First outstanding todo in phase order */
export function getNextRequiredTodo(
  plan: PersistedLeadDevPlan,
): LeadDevTodo | null {
  for (const phase of plan.phases ?? []) {
    const next = (phase.todos ?? []).find(
      (t) => t.status === 'pending' || t.status === 'in_progress',
    );
    if (next) return next;
  }
  return null;
}

/**
 * Plan valid for spawn when active and either:
 * - outstanding todos remain (ignores 4h mtime), or
 * - all todos complete and persistedAt within TTL
 */
export function hasValidLeadDevPlanForSpawn(
  projectRoot = process.cwd(),
  _sessionId?: string | null,
): boolean {
  const plan = loadPersistedLeadDevPlan(projectRoot);
  if (!plan?.active) return false;
  if (isLeadDevPlanStale(plan, projectRoot)) return false;

  const outstanding = getOutstandingTodos(plan);
  if (outstanding.length > 0) return true;

  const persistedAt = plan.persistedAt;
  if (!persistedAt) {
    try {
      const stat = fs.statSync(leadDevPlanStatePath(projectRoot));
      return Date.now() - stat.mtimeMs <= DEFAULT_PENDING_TTL_MS;
    } catch {
      return false;
    }
  }
  return Date.now() - new Date(persistedAt).getTime() <= DEFAULT_PENDING_TTL_MS;
}

export function isSynthesisRealignmentPlan(plan: PersistedLeadDevPlan): boolean {
  return (plan.phases ?? []).some((p) => p.id === SYNTHESIS_REALIGNMENT_PHASE_ID);
}

export function getSynthesisConsultTodos(plan: PersistedLeadDevPlan): LeadDevTodo[] {
  const phase = (plan.phases ?? []).find((p) => p.id === SYNTHESIS_REALIGNMENT_PHASE_ID);
  return phase?.todos ?? [];
}

export function areSynthesisConsultTodosComplete(plan: PersistedLeadDevPlan): boolean {
  const todos = getSynthesisConsultTodos(plan);
  return todos.length > 0 && todos.every((t) => t.status === 'completed');
}
