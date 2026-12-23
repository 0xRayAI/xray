/**
 * 0xRay Orchestrator MCP Server
 * 
 * This is a re-export from the new modular structure.
 * For the full implementation, see: src/mcps/orchestrator/
 * 
 * @deprecated Use src/mcps/orchestrator/server.ts instead
 */

import * as fs from 'fs';
import { isDirectRun } from "./direct-run.js";
import { frameworkLogger } from '../core/framework-logger.js';

export { OrchestratorServer, createOrchestratorServer } from './orchestrator/server.js';

// Re-export types for backward compatibility
export type {
  AgentCapability,
  OrchestrationTask,
  ExecutionPlan,
  OrchestrationResult,
  ComplexityAnalysis,
  TaskValidation,
  OrchestrationStatus,
  TaskExecutionContext,
} from './orchestrator/types.js';

// Run if called directly
if (isDirectRun(import.meta.url)) {
  const { createOrchestratorServer } = await import('./orchestrator/server.js');
  const server = createOrchestratorServer();
  server.start().catch((error) => {
    frameworkLogger.log("mcps/orchestrator", "start", "error", { error: String(error) });
    process.exit(1);
  });
}
