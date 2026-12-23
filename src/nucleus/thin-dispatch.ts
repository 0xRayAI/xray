/**
 * xray Nucleus — thinDispatch (Phase 1E)
 *
 * Stable nucleus surface for complexity scoring and agent routing.
 * Wraps ComplexityAnalyzer; delegates routing to complexity-core utilities.
 *
 * Import from here or from delegation/index.ts (which re-exports these).
 */

import { frameworkLogger } from "../core/framework-logger.js";
import { lensPlane } from "../integrations/hooks/goggles-pipeline.mjs";
import {
  ComplexityMetrics,
  ComplexityScore,
  ComplexityLevel,
  ComplexityThresholds,
  DEFAULT_THRESHOLDS,
  getLevelFromScore,
  getAgentForTier,
  getAgentCountForLevel,
  getStrategyForLevel,
  levelToTier,
} from "../delegation/complexity-core.js";
import { ComplexityAnalyzer } from "../delegation/complexity-analyzer.js";
import {
  ensureMemoryRoutingProviderSync,
  initializeMemoryRouting,
} from "../memory-routing/index.js";
import type { MemorySignalLessons } from "../memory-routing/types.js";

export type { ComplexityMetrics, ComplexityScore, ComplexityLevel, ComplexityThresholds };

export const NUCLEUS_THIN_DISPATCH_VERSION = "0.1.0";

/**
 * Score the complexity of an operation given its description and context.
 * Primary entry point for thinDispatch complexity scoring in the nucleus.
 */
export function scoreComplexity(
  operation: string,
  context: unknown,
  thresholds?: ComplexityThresholds
): ComplexityScore {
  const analyzer = new ComplexityAnalyzer();
  if (thresholds) {
    analyzer.setThresholds(thresholds);
  }
  const metrics = analyzer.analyzeComplexity(operation, context);
  const score = analyzer.calculateComplexityScore(metrics);

  frameworkLogger.log("nucleus-thin-dispatch", "score-complexity", "info", {
    operation: operation.substring(0, 100),
    score: score.score,
    level: score.level,
    strategy: score.recommendedStrategy,
  });

  return score;
}

/**
 * Route a complexity score / level to the appropriate agent type.
 * Uses core complexity-core mappings (tier → agent).
 */
export function routeToAgent(
  scoreOrLevel: number | ComplexityScore,
  level?: ComplexityLevel
): string {
  let effectiveLevel: ComplexityLevel;

  if (level) {
    effectiveLevel = level;
  } else if (typeof scoreOrLevel === "object" && scoreOrLevel !== null) {
    effectiveLevel = (scoreOrLevel as ComplexityScore).level;
  } else if (typeof scoreOrLevel === "number") {
    effectiveLevel = getLevelFromScore(scoreOrLevel);
  } else {
    effectiveLevel = "simple";
  }

  const tier = levelToTier(effectiveLevel);
  return getAgentForTier(tier);
}

/**
 * Convenience: score first, then route — one call.
 * One named card: the route is that card's first file, and the agent is not the researcher.
 * Two names stay quiet. A look that names no plane stops. Repertoire may still change the agent when a law matches.
 */
export function scoreAndRoute(
  operation: string,
  context: unknown,
  thresholds?: ComplexityThresholds
): { score: ComplexityScore; agent: string; file?: string; lens?: string; memoryRouting?: { providerId: string; adjustedScore: number; signals: string[]; overridden: boolean; lessons?: MemorySignalLessons[] } } {
  initializeMemoryRouting();
  const score = scoreComplexity(operation, context, thresholds);
  const plane = lensPlane(operation);
  if (plane.stop) {
    return { score, agent: "", lens: "Name one plane." };
  }
  const baseAgent = routeToAgent(score);
  let agent = baseAgent;

  const provider = ensureMemoryRoutingProviderSync();
  let memoryRouting: { providerId: string; adjustedScore: number; signals: string[]; overridden: boolean } | undefined;

  if (provider.id !== "null") {
    const resolved = provider.resolveThinDispatch(agent, operation, score.score);
    agent = resolved.agent;
    memoryRouting = {
      providerId: resolved.context.providerId,
      adjustedScore: resolved.adjustedScore,
      signals: resolved.context.matchedSignals,
      overridden: agent !== baseAgent,
      ...(resolved.context.lessons ? { lessons: resolved.context.lessons } : {}),
    };

    const adjustedLevel = getLevelFromScore(resolved.adjustedScore, thresholds);
    frameworkLogger.log("nucleus-thin-dispatch", "memory-routing", "info", {
      providerId: resolved.context.providerId,
      baseAgent,
      resolvedAgent: agent,
      baseScore: score.score,
      adjustedScore: resolved.adjustedScore,
      level: adjustedLevel,
      signals: resolved.context.matchedSignals,
    });

    return {
      score: {
        ...score,
        score: resolved.adjustedScore,
        level: adjustedLevel,
        recommendedStrategy: getStrategyForLevel(adjustedLevel),
        estimatedAgents: getAgentCountForLevel(adjustedLevel),
      },
      agent,
      ...(plane.files[0] ? { file: plane.files[0] } : {}),
      memoryRouting,
    };
  }

  return { score, agent, ...(plane.files[0] ? { file: plane.files[0] } : {}) };
}
