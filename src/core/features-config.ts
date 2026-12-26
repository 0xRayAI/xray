/**
 * Features Configuration Loader
 *
 * Loads and validates the unified features configuration from features.json
 * Supports token optimization, model routing, batch operations, and more.
 *
 * @since 2026-01-25
 */

import * as fs from "fs";
import * as path from "path";
import { getConfigDir, resolveConfigPath } from "./config-paths.js";
import type { MemoryRoutingConfig } from "../memory-routing/types.js";
import type {
  SuitHost,
  SuitProfile,
  SuitTemperamentConfig,
} from "../nucleus/suit-temperament.js";

export type { MemoryRoutingConfig };

/**
 * Backward-compatible XrayConfig slice returned by getXrayConfig().
 * Defined here so FeaturesConfigLoader remains the single source of configuration (#1477).
 */
export interface XrayConfig {
  multi_agent_orchestration: MultiAgentOrchestrationConfig;
  autonomous_reporting: AutonomousReportingConfig;
  disabled_agents: string[];
}

// ============================================================================
// Type Definitions
// ============================================================================

export interface TokenOptimizationConfig {
  enabled: boolean;
  max_context_tokens: number;
  prune_after_task: boolean;
  summarize_tool_outputs: boolean;
  context_compression: {
    enabled: boolean;
    threshold_tokens: number;
    compression_ratio: number;
  };
}

export interface TokenManagementConfig {
  maxPromptTokens: number;
  warningThreshold: number;
  modelLimits: Record<string, number>;
  contextPruning: {
    enabled: boolean;
    aggressivePruning: boolean;
    preserveCriticalContext: boolean;
  };
}

export interface CacheSettingsConfig {
  enabled: boolean;
  max_size_mb: number;
  ttl_seconds: number;
  auto_cleanup_interval_seconds: number;
}

export interface MemoryManagementConfig {
  max_heap_mb: number;
  gc_interval_ms: number;
  force_gc_on_threshold: boolean;
}

const LEGACY_CONFIG_KEYS = ["token_management", "cache_settings", "memory_management"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mergeLegacyBlock(legacy: Record<string, unknown>, current: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = { ...legacy };
  for (const [key, value] of Object.entries(current)) {
    if (key === "__proto__") continue;
    const previous = result[key];
    result[key] = isRecord(previous) && isRecord(value) ? mergeLegacyBlock(previous, value) : value;
  }
  return result;
}

export interface TaskRouting {
  model: string;
  max_tokens: number;
  description: string;
}

export interface ModelRoutingConfig {
  enabled: boolean;
  default_model?: string;
  fallback_model?: string;
  task_routing?: {
    file_read?: TaskRouting;
    grep_search?: TaskRouting;
    simple_edit?: TaskRouting;
    bulk_refactor?: TaskRouting;
    architecture_review?: TaskRouting;
    security_audit?: TaskRouting;
    git_operations?: TaskRouting;
    documentation?: TaskRouting;
    code_generation?: TaskRouting;
    debugging?: TaskRouting;
  };
}

export interface BatchOperationsConfig {
  enabled: boolean;
  prefer_sed_for_replacements: boolean;
  parallel_file_updates: boolean;
  max_concurrent_edits: number;
  auto_batch_threshold: number;
}

export interface MultiAgentOrchestrationConfig {
  enabled: boolean;
  coordination_model: "async-multi-agent" | "sync-multi-agent";
  max_concurrent_agents: number;
  task_distribution_strategy:
    | "capability-based"
    | "load-balanced"
    | "round-robin";
  conflict_resolution: "expert-priority" | "majority-vote" | "consensus";
  progress_tracking: boolean;
  session_persistence: boolean;
  /** Lead-dev operating model (codex 67–68) — ON when suit is worn */
  lead_dev_mode?: boolean;
  per_suite_test_triage?: boolean;
  phased_plan_threshold?: number;
  auto_consult_major_work?: boolean;
  /** Codex 69 — block new MCP/skill/handler files via PreToolUse (default true) */
  no_new_surface?: boolean;
  /** PreToolUse gate after delegate-deferred (default true when lead_dev_mode) */
  auto_chain_delegations?: boolean;
  /** Hours before unstarted lead-dev plan is archived (default 8) */
  plan_stale_hours?: number;
  /** Hours spawn-plan-stale persists after archival (default 24) */
  plan_archive_marker_hours?: number;
  /** Sibling workspace roots for multi-repo session boot metadata */
  sibling_repos?: Array<string | { path: string; label?: string }>;
  /** Auto-run 3-agent confer at synthesis checkpoint */
  confer_on_synthesis?: boolean;
  confer?: { enabled?: boolean; on_synthesis?: boolean };
}

/** 0xRay 4.0 — nucleus SSOT. See docs-site/docs/guides/v3-temperament.md */
export type { SuitHost, SuitProfile, SuitTemperamentConfig };

/** Reflection triggers merged from legacy auto_reflection when synthesis is configured */
export interface SynthesisReflectionConfig {
  mode?: AutoReflectionConfig['mode'];
  triggers?: AutoReflectionConfig['triggers'];
  thresholds?: AutoReflectionConfig['thresholds'];
}

/** Periodic reflect & realign checkpoint (Synthesis) */
export interface SynthesisConfig {
  enabled: boolean;
  every_n_gates: number;
  every_n_turns: number;
  every_n_todos_completed: number;
  /** SSOT for reflection triggers when synthesis enabled; seeded from auto_reflection */
  reflection?: SynthesisReflectionConfig;
}

export interface AutonomousReportingConfig {
  enabled: boolean;
  interval_minutes: number;
  auto_schedule: boolean;
  include_health_assessment: boolean;
  include_agent_activities: boolean;
  include_pipeline_operations: boolean;
  include_critical_issues: boolean;
  include_recommendations: boolean;
  report_retention_days: number;
  notification_channels: string[];
}

export interface AgentManagementConfig {
  disabled_agents: string[];
  agent_models: Record<string, string>;
  performance_limits: {
    max_task_duration_ms: number;
    max_memory_usage_mb: number;
    max_tokens_per_request: number;
  };
}

export interface RefactoringConfig {
  enabled: boolean;
  automatic_detection: boolean;
  require_user_approval: boolean;
  max_complexity_threshold: number;
  safe_mode: boolean;
  batch_mode: boolean;
}

export interface ActivityLoggingConfig {
  enabled: boolean;
  level: "debug" | "info" | "warn" | "error";
  include_performance_metrics: boolean;
  include_agent_states: boolean;
  include_token_usage: boolean;
  retention_days: number;
  log_to_file: boolean;
  log_path: string;
}

export interface SecurityConfig {
  enabled: boolean;
  prompt_sanitization: boolean;
  vulnerability_scanning: boolean;
  code_review_enforcement: boolean;
  security_score_threshold: number;
}

export interface PerformanceMonitoringConfig {
  enabled: boolean;
  real_time_metrics: boolean;
  benchmark_tracking: boolean;
  token_tracking: boolean;
  cost_tracking: boolean;
  alerting: {
    enabled: boolean;
    performance_degradation_threshold: number;
    error_rate_threshold: number;
    cost_threshold_daily: number;
  };
}

export interface CachingConfig {
  enabled: boolean;
  file_content_cache: boolean;
  search_result_cache: boolean;
  cache_ttl_seconds: number;
  max_cache_size_mb: number;
}

export interface PublishConfig {
  enabled: boolean;
  require_documentation: {
    enabled: boolean;
    required_files: string[];
    readme_version_sync: boolean;
  };
  require_reflection: {
    enabled: boolean;
    max_age_days: number;
    auto_create_on_publish: boolean;
  };
  require_pipeline_tests: {
    enabled: boolean;
    min_pipeline_tests: number;
  };
}

export interface CommitCycleConfig {
  enabled: boolean;
  auto_commit: {
    enabled: boolean;
    force_commit_after_minutes: number;
    min_changes_to_commit: number;
  };
  require_reflection: {
    enabled: boolean;
    max_commits_since_reflection: number;
    auto_remind: boolean;
  };
  validation: {
    block_on_lint_errors: boolean;
    block_on_test_failures: boolean;
    auto_fix_on_commit: boolean;
  };
}

export interface ReflectionConfig {
  enabled: boolean;
  auto_generate: boolean;
  include_patterns: string[];
  min_quality_score: number;
  store_inference_data: boolean;
}

export interface AutoReflectionConfig {
  mode: "full" | "minimal" | "off";
  description: string;
  triggers: {
    ci_failure: { enabled: boolean; auto_generate_stub: boolean };
    commit_threshold: { enabled: boolean; threshold: number; auto_generate_stub: boolean };
    time_threshold: { enabled: boolean; days: number; auto_generate_stub: boolean };
    test_failure: { enabled: boolean; auto_generate_stub: boolean };
    deployment: { enabled: boolean; auto_generate_stub: boolean };
  };
  thresholds: {
    full: { commit_threshold: number; days_threshold: number; auto_generate: boolean; auto_commit: boolean; prompt_user: boolean };
    minimal: { commit_threshold: number; days_threshold: number; auto_generate: boolean; auto_commit: boolean; prompt_user: boolean };
    off: { commit_threshold: number; days_threshold: number; auto_generate: boolean; auto_commit: boolean; prompt_user: boolean };
  };
}

export interface InferenceConfig {
  description: string;
  enabled: boolean;
  workflow_dir: string;
  reports_dir: string;
  pattern_matching: {
    enabled: boolean;
    confidence_threshold: number;
  };
}

export interface KernelConfig {
  description: string;
  enabled: boolean;
  pattern_learning: {
    enabled: boolean;
    learning_interval_ms: number;
    auto_apply_threshold: number;
    min_success_rate: number;
  };
  confidence: {
    default_threshold: number;
    routing_adjustment: number;
  };
}

export interface ProcessorsConfig {
  description: string;
  enabled: boolean;
  pre_processors: {
    enabled: boolean;
    priority_order: string[];
  };
  post_processors: {
    enabled: boolean;
    priority_order: string[];
  };
}

export interface EnforcementConfig {
  description: string;
  enabled: boolean;
  auto_fix: {
    enabled: boolean;
    require_approval: boolean;
  };
  codex_validation: {
    enabled: boolean;
    strict_mode: boolean;
  };
}

export interface AgentSpawnConfig {
  enabled: boolean;
  max_concurrent: number;
  max_per_type: number;
  spawn_cooldown_ms: number;
  rate_limit_per_minute: number;
}

export interface DelegationConfig {
  enabled: boolean;
  confidence_threshold: number;
  enable_intelligent_routing: boolean;
}

export interface ComplexityThresholds {
  simple: number;
  moderate: number;
  complex: number;
  enterprise: number;
}

export interface AnalyticsConfig {
  enabled: boolean;
  default_limit: number;
  min_samples_for_calibration: number;
  track_complexity_accuracy: boolean;
  track_agent_performance: boolean;
}

export interface PatternLearningConfig {
  enabled: boolean;
  learning_interval_ms: number;
  auto_apply_threshold: number;
  min_success_rate: number;
}

export interface StoryTypeConfig {
  location: string;
  min_words: number;
  ideal_words: number;
  framework: string;
}

export interface StorytellingTriggerConfig {
  enabled: boolean;
  threshold?: number;
  story_type: string;
  remind_user?: boolean;
  file_count_threshold?: number;
  duration_minutes_threshold?: number;
  require_saga?: boolean;
  block_without_story?: boolean;
}

export interface StorytellingQualityRequirements {
  require_frontmatter: boolean;
  require_key_takeaways: boolean;
  require_what_next: boolean;
  fact_check_before_publish: boolean;
  peer_review_agent: string;
}

export interface StorytellingConfig {
  enabled: boolean;
  reflection_triggers: {
    commit_count: StorytellingTriggerConfig;
    publish: StorytellingTriggerConfig;
    complex_changes: StorytellingTriggerConfig;
    session_duration: StorytellingTriggerConfig;
  };
  story_types: {
    reflection: StoryTypeConfig;
    saga: StoryTypeConfig;
    journey: StoryTypeConfig;
    narrative: StoryTypeConfig;
  };
  quality_requirements: StorytellingQualityRequirements;
}

export interface InferenceGovernanceProposalDefaults {
  source?: string;
  onChain?: boolean;
}

export interface InferenceGovernanceDecisionLogic {
  pass_confidence_min?: number;
  revision_confidence_max?: number;
  vote_weight_multiplier?: number;
}

/** Full inference_governance block. Shipped enabled is false. */
export interface InferenceGovernanceConfig {
  enabled?: boolean;
  request_timeout_ms?: number;
  min_confidence_threshold?: number;
  proposal_defaults?: InferenceGovernanceProposalDefaults;
  local_mode?: boolean;
  require_external_dynamo?: boolean;
  endpoint_url?: string;
  decision_logic?: InferenceGovernanceDecisionLogic;
}

export interface FeaturesConfig {
  version?: string;
  description: string;
  token_optimization: TokenOptimizationConfig;
  /** Token caps previously shipped in config.json. */
  token_management?: TokenManagementConfig;
  cache_settings?: CacheSettingsConfig;
  memory_management?: MemoryManagementConfig;
  model_routing: ModelRoutingConfig;
  batch_operations: BatchOperationsConfig;
  multi_agent_orchestration: MultiAgentOrchestrationConfig;
  autonomous_reporting: AutonomousReportingConfig;
  agent_management: AgentManagementConfig;
  refactoring: RefactoringConfig;
  activity_logging: ActivityLoggingConfig;
  security: SecurityConfig;
  performance_monitoring: PerformanceMonitoringConfig;
  caching: CachingConfig;
  agent_spawn?: AgentSpawnConfig;
  delegation?: DelegationConfig;
  complexity_thresholds?: ComplexityThresholds;
  analytics?: AnalyticsConfig;
  pattern_learning?: PatternLearningConfig;
  publish?: PublishConfig;
  commit_cycle?: CommitCycleConfig;
  reflection?: ReflectionConfig;
  storytelling?: StorytellingConfig;
  auto_reflection?: AutoReflectionConfig;
  inference?: InferenceConfig;
  /** External Dynamo pass. Off uses the local decision matrix. */
  inference_governance?: InferenceGovernanceConfig;
  memory_routing?: MemoryRoutingConfig;
  /** Marker is opt-in and the shipped default is off. */
  grok_postprocessor_light?: boolean;
  /** P2 — git post-commit session inference capture */
  inference_session_capture?: {
    enabled?: boolean;
    min_commits?: number;
    lookback_commits?: number;
  };
  synthesis: SynthesisConfig;
  kernel?: KernelConfig;
  processors?: ProcessorsConfig;
  enforcement?: EnforcementConfig;
  /** v3 temperament — missing key means guided (existing consumers unchanged) */
  suit_temperament?: SuitTemperamentConfig;
}

// ============================================================================
// Task Type Detection
// ============================================================================

export type TaskType =
  | "file_read"
  | "grep_search"
  | "simple_edit"
  | "bulk_refactor"
  | "architecture_review"
  | "security_audit"
  | "git_operations"
  | "documentation"
  | "code_generation"
  | "debugging"
  | "unknown";

/**
 * Detect task type from tool name and context
 */
export function detectTaskType(
  toolName: string,
  context?: { fileCount?: number; isComplex?: boolean },
): TaskType {
  const toolLower = toolName.toLowerCase();

  // File operations
  if (toolLower.includes("read") || toolLower === "cat") {
    return "file_read";
  }

  // Search operations
  if (
    toolLower.includes("grep") ||
    toolLower.includes("search") ||
    toolLower.includes("find")
  ) {
    return "grep_search";
  }

  // Git operations
  if (
    toolLower.includes("git") ||
    toolLower.includes("commit") ||
    toolLower.includes("push")
  ) {
    return "git_operations";
  }

  // Edit operations - check complexity
  if (
    toolLower.includes("edit") ||
    toolLower.includes("write") ||
    toolLower.includes("sed")
  ) {
    const fileCount = context?.fileCount ?? 1;
    const isComplex = context?.isComplex ?? false;

    if (fileCount > 5 || isComplex) {
      return "bulk_refactor";
    }
    return "simple_edit";
  }

  // Documentation
  if (
    toolLower.includes("doc") ||
    toolLower.includes("readme") ||
    toolLower.includes("markdown")
  ) {
    return "documentation";
  }

  // Security
  if (
    toolLower.includes("security") ||
    toolLower.includes("audit") ||
    toolLower.includes("vulnerability")
  ) {
    return "security_audit";
  }

  // Architecture
  if (
    toolLower.includes("architect") ||
    toolLower.includes("design") ||
    toolLower.includes("structure")
  ) {
    return "architecture_review";
  }

  // Code generation
  if (
    toolLower.includes("generate") ||
    toolLower.includes("create") ||
    toolLower.includes("implement")
  ) {
    return "code_generation";
  }

  // Debugging
  if (
    toolLower.includes("debug") ||
    toolLower.includes("fix") ||
    toolLower.includes("error")
  ) {
    return "debugging";
  }

  return "unknown";
}

// ============================================================================
// Features Config Loader
// ============================================================================

export class FeaturesConfigLoader {
  private featuresPath: string;
  private cachedConfig: FeaturesConfig | null = null;
  private cacheExpiry: number = 30000; // 30 seconds
  private lastLoadTime: number = 0;

  constructor(featuresPath?: string) {
this.featuresPath = featuresPath || resolveConfigPath("features.json") || path.join(getConfigDir(), "features.json");
  }

  /**
   * Load features configuration
   */
  public loadConfig(): FeaturesConfig {
    const now = Date.now();

    // Return cached config if still valid
    if (this.cachedConfig && now - this.lastLoadTime < this.cacheExpiry) {
      return this.cachedConfig;
    }

    try {
      const configPath = path.resolve(process.cwd(), this.featuresPath);

      const legacy = this.readLegacyConfig(configPath);
      if (!fs.existsSync(configPath)) {
        return legacy ? this.mergeWithDefaults(legacy) : this.getDefaultConfig();
      }

      let configData = JSON.parse(fs.readFileSync(configPath, "utf-8"));
      if (legacy && isRecord(configData)) {
        configData = { ...configData };
        for (const key of LEGACY_CONFIG_KEYS) {
          const oldValue = legacy[key];
          if (!isRecord(oldValue)) continue;
          const current = configData[key];
          configData[key] = isRecord(current) ? mergeLegacyBlock(oldValue, current) : (current ?? oldValue);
        }
      }
      const config = this.mergeWithDefaults(configData);

      this.cachedConfig = config;
      this.lastLoadTime = now;

      return config;
    } catch (error) {
      // Silent fallback to defaults on error - frameworkLogger not available here
      return this.getDefaultConfig();
    }
  }

  /**
   * Read-only compatibility for consumer config.json files left by earlier releases.
   * Explicit features.json values always take precedence.
   */
  private readLegacyConfig(configPath: string): Partial<FeaturesConfig> | null {
    if (path.basename(configPath) !== "features.json") return null;
    try {
      const legacyPath = path.join(path.dirname(configPath), "config.json");
      if (!fs.existsSync(legacyPath)) return null;
      const data: unknown = JSON.parse(fs.readFileSync(legacyPath, "utf-8"));
      if (!isRecord(data)) return null;
      const result: Record<string, unknown> = {};
      for (const key of LEGACY_CONFIG_KEYS) {
        if (isRecord(data[key])) result[key] = data[key];
      }
      return Object.keys(result).length > 0 ? result as Partial<FeaturesConfig> : null;
    } catch {
      return null;
    }
  }

  /**
   * Get model for a specific task type
   */
  public getModelForTask(taskType: TaskType): string {
    const config = this.loadConfig();

    if (!config.model_routing?.enabled) {
      return config.model_routing?.default_model || "claude-sonnet-4";
    }

    const taskRouting = config.model_routing?.task_routing;
    const taskConfig = taskRouting
      ? taskRouting[taskType as keyof typeof taskRouting]
      : undefined;
    if (taskConfig) {
      return taskConfig.model;
    }

    return config.model_routing?.default_model || "claude-sonnet-4";
  }

  /**
   * Get max tokens for a specific task type
   */
  public getMaxTokensForTask(taskType: TaskType): number {
    const config = this.loadConfig();
    const taskRouting = config.model_routing?.task_routing;
    const taskConfig = taskRouting
      ? taskRouting[taskType as keyof typeof taskRouting]
      : undefined;

    if (taskConfig) {
      return taskConfig.max_tokens;
    }

    return 4000; // Default
  }

  /**
   * Check if a feature is enabled
   */
  public isFeatureEnabled(feature: keyof FeaturesConfig): boolean {
    const config = this.loadConfig();
    const featureConfig = config[feature];

    if (
      typeof featureConfig === "object" &&
      featureConfig !== null &&
      "enabled" in featureConfig
    ) {
      return (featureConfig as { enabled: boolean }).enabled;
    }

    return false;
  }

  /**
   * Get token optimization settings
   */
  public getTokenOptimization(): TokenOptimizationConfig {
    return this.loadConfig().token_optimization;
  }

  /**
   * Get batch operation settings
   */
  public getBatchOperations(): BatchOperationsConfig {
    return this.loadConfig().batch_operations;
  }

  /**
   * Get agent spawn settings
   */
  public getAgentSpawn(): AgentSpawnConfig | undefined {
    return this.loadConfig().agent_spawn;
  }

  /**
   * Get activity logging settings
   */
  public getActivityLogging(): ActivityLoggingConfig {
    return this.loadConfig().activity_logging;
  }

  /**
   * Get performance monitoring alerting settings
   */
  public getAlertingConfig(): {
    enabled: boolean;
    performance_degradation_threshold: number;
    error_rate_threshold: number;
    cost_threshold_daily: number;
  } {
    return this.loadConfig().performance_monitoring?.alerting || {
      enabled: true,
      performance_degradation_threshold: 20,
      error_rate_threshold: 5,
      cost_threshold_daily: 10,
    };
  }

  /**
   * Check if alerting is enabled from config
   */
  public isAlertingEnabled(): boolean {
    return this.loadConfig().performance_monitoring?.alerting?.enabled ?? true;
  }

  /**
   * Check if agent is disabled
   */
  public isAgentDisabled(agentName: string): boolean {
    const config = this.loadConfig();
    return config.agent_management.disabled_agents.includes(agentName);
  }

  /**
   * Get agent model assignment
   */
  public getAgentModel(agentName: string): string {
    const config = this.loadConfig();
    return (
      config.agent_management?.agent_models?.[agentName] ||
      config.model_routing?.default_model ||
      "claude-sonnet-4"
    );
  }

  /**
   * Merge loaded config with defaults
   */
  private mergeWithDefaults(
    configData: Partial<FeaturesConfig>,
  ): FeaturesConfig {
    const defaults = this.getDefaultConfig();

    return {
      ...defaults,
      ...configData,
      token_optimization: {
        ...defaults.token_optimization,
        ...configData.token_optimization,
        context_compression: {
          ...defaults.token_optimization.context_compression,
          ...configData.token_optimization?.context_compression,
        },
      },
      model_routing: {
        ...defaults.model_routing,
        ...configData.model_routing,
        task_routing: {
          ...defaults.model_routing.task_routing,
          ...configData.model_routing?.task_routing,
        },
      },
      batch_operations: {
        ...defaults.batch_operations,
        ...configData.batch_operations,
      },
      multi_agent_orchestration: {
        ...defaults.multi_agent_orchestration,
        ...configData.multi_agent_orchestration,
      },
      autonomous_reporting: {
        ...defaults.autonomous_reporting,
        ...configData.autonomous_reporting,
      },
      agent_management: {
        ...defaults.agent_management,
        ...configData.agent_management,
        performance_limits: {
          ...defaults.agent_management.performance_limits,
          ...configData.agent_management?.performance_limits,
        },
      },
      refactoring: {
        ...defaults.refactoring,
        ...configData.refactoring,
      },
      activity_logging: {
        ...defaults.activity_logging,
        ...configData.activity_logging,
      },
      security: {
        ...defaults.security,
        ...configData.security,
      },
      performance_monitoring: {
        ...defaults.performance_monitoring,
        ...configData.performance_monitoring,
        alerting: {
          ...defaults.performance_monitoring.alerting,
          ...configData.performance_monitoring?.alerting,
        },
      },
      caching: {
        ...defaults.caching,
        ...configData.caching,
      },
      synthesis: (() => {
        const merged = {
          ...defaults.synthesis,
          ...configData.synthesis,
        };
        const reflection =
          configData.synthesis?.reflection ??
          (configData.auto_reflection
            ? {
                mode: configData.auto_reflection.mode,
                triggers: configData.auto_reflection.triggers,
                thresholds: configData.auto_reflection.thresholds,
              }
            : undefined);
        if (reflection) {
          merged.reflection = reflection;
        }
        return merged;
      })(),
    };
  }

  /**
   * Get default configuration
   */
  public getDefaultConfig(): FeaturesConfig {
    return {
      description: "0xRay Framework - Unified Feature Configuration",

      token_optimization: {
        enabled: true,
        max_context_tokens: 50000,
        prune_after_task: true,
        summarize_tool_outputs: true,
        context_compression: {
          enabled: true,
          threshold_tokens: 40000,
          compression_ratio: 0.5,
        },
      },

      model_routing: {
        enabled: true,
        // Use OpenCode's default model for all tasks
        // Task-based model selection can be configured in opencode.json
      },

      batch_operations: {
        enabled: true,
        prefer_sed_for_replacements: true,
        parallel_file_updates: true,
        max_concurrent_edits: 10,
        auto_batch_threshold: 5,
      },

      multi_agent_orchestration: {
        enabled: true,
        coordination_model: "async-multi-agent",
        max_concurrent_agents: 3,
        task_distribution_strategy: "capability-based",
        conflict_resolution: "expert-priority",
        progress_tracking: true,
        session_persistence: true,
        lead_dev_mode: true,
        per_suite_test_triage: true,
        phased_plan_threshold: 25,
        auto_consult_major_work: true,
        no_new_surface: true,
      },

      autonomous_reporting: {
        enabled: false,
        interval_minutes: 60,
        auto_schedule: false,
        include_health_assessment: true,
        include_agent_activities: true,
        include_pipeline_operations: true,
        include_critical_issues: true,
        include_recommendations: true,
        report_retention_days: 30,
        notification_channels: ["console"],
      },

      agent_management: {
        disabled_agents: [],
        agent_models: {
          // Use default model from OpenCode configuration
        },
        performance_limits: {
          max_task_duration_ms: 30000,
          max_memory_usage_mb: 512,
          max_tokens_per_request: 16000,
        },
      },

      refactoring: {
        enabled: true,
        automatic_detection: true,
        require_user_approval: false,
        max_complexity_threshold: 80,
        safe_mode: true,
        batch_mode: true,
      },

      activity_logging: {
        enabled: false,  // Disabled by default to reduce verbose logging
        level: "warn",   // Only log warnings and errors by default
        include_performance_metrics: false,
        include_agent_states: false,
        include_token_usage: true,  // Keep token usage for debugging
        retention_days: 3,  // Shorter retention
        log_to_file: false,  // Don't log to file by default
        log_path: ".opencode/logs",
      },

      security: {
        enabled: true,
        prompt_sanitization: true,
        vulnerability_scanning: true,
        code_review_enforcement: true,
        security_score_threshold: 70,
      },

      performance_monitoring: {
        enabled: true,
        real_time_metrics: true,
        benchmark_tracking: true,
        token_tracking: true,
        cost_tracking: true,
        alerting: {
          enabled: true,
          performance_degradation_threshold: 20,
          error_rate_threshold: 5,
          cost_threshold_daily: 10.0,
        },
      },

      caching: {
        enabled: true,
        file_content_cache: true,
        search_result_cache: true,
        cache_ttl_seconds: 300,
        max_cache_size_mb: 50,
      },

      inference: {
        description: "The cycle runs from the CLI command inference:run and the session wake does not start it.",
        enabled: true,
        workflow_dir: ".xray/inference",
        reports_dir: ".xray/reports",
        pattern_matching: {
          enabled: true,
          confidence_threshold: 0.7,
        },
      },

      synthesis: {
        enabled: false,
        every_n_gates: 12,
        every_n_turns: 0,
        every_n_todos_completed: 0,
      },
    };
  }

  /**
   * Clear configuration cache
   */
  public clearCache(): void {
    this.cachedConfig = null;
    this.lastLoadTime = 0;
  }

  /**
   * Save current configuration to file
   */
  public saveConfig(config: Partial<FeaturesConfig>): void {
    try {
      const configPath = path.resolve(process.cwd(), this.featuresPath);
      const currentConfig = this.loadConfig();
      const mergedConfig = this.mergeWithDefaults({
        ...currentConfig,
        ...config,
      });

      fs.writeFileSync(configPath, JSON.stringify(mergedConfig, null, 2));
      this.clearCache();
    } catch (error) {
      // Silent fail - frameworkLogger not available here
      throw error;
    }
  }

  /**
   * Enable a feature
   */
  public enableFeature(feature: keyof FeaturesConfig): void {
    const config = this.loadConfig();
    const featureConfig = config[feature];

    if (
      typeof featureConfig === "object" &&
      featureConfig !== null &&
      "enabled" in featureConfig
    ) {
      (featureConfig as { enabled: boolean }).enabled = true;
      this.saveConfig({
        [feature]: featureConfig,
      } as unknown as Partial<FeaturesConfig>);
    }
  }

  /**
   * Disable a feature
   */
  public disableFeature(feature: keyof FeaturesConfig): void {
    const config = this.loadConfig();
    const featureConfig = config[feature];

    if (
      typeof featureConfig === "object" &&
      featureConfig !== null &&
      "enabled" in featureConfig
    ) {
      (featureConfig as { enabled: boolean }).enabled = false;
      this.saveConfig({
        [feature]: featureConfig,
      } as unknown as Partial<FeaturesConfig>);
    }
  }

  /**
   * Get XrayConfig-shaped slice for backward compatibility
   * @deprecated Use individual getters or loadConfig() directly instead.
   */
  public getXrayConfig(): XrayConfig {
    const config = this.loadConfig();
    return {
      multi_agent_orchestration: config.multi_agent_orchestration,
      autonomous_reporting: config.autonomous_reporting,
      disabled_agents: config.agent_management?.disabled_agents ?? [],
    };
  }

  public getTokenManagement(): FeaturesConfig["token_optimization"] | undefined {
    return this.loadConfig().token_optimization;
  }

  public getProcessors(): ProcessorsConfig | undefined {
    return this.loadConfig().processors;
  }

  public getCommitCycle(): CommitCycleConfig | undefined {
    return this.loadConfig().commit_cycle;
  }

  public getStorytelling(): StorytellingConfig | undefined {
    return this.loadConfig().storytelling;
  }

  public getInference(): InferenceConfig | undefined {
    return this.loadConfig().inference;
  }

  public getMemoryRouting(): MemoryRoutingConfig | undefined {
    return this.loadConfig().memory_routing;
  }

  public getPublish(): PublishConfig | undefined {
    return this.loadConfig().publish;
  }

  public getAutoReporting(): AutonomousReportingConfig | undefined {
    return this.loadConfig().autonomous_reporting;
  }

  public getGovernance(): InferenceConfig | FeaturesConfig["enforcement"] | undefined {
    const config = this.loadConfig();
    return config.inference;
  }
}

// Export singleton instance
export const featuresConfigLoader = new FeaturesConfigLoader();

// Export convenience functions
export const getModelForTask = (taskType: TaskType) =>
  featuresConfigLoader.getModelForTask(taskType);

export const isFeatureEnabled = (feature: keyof FeaturesConfig) =>
  featuresConfigLoader.isFeatureEnabled(feature);

export const getTokenOptimization = () =>
  featuresConfigLoader.getTokenOptimization();

export const getBatchOperations = () =>
  featuresConfigLoader.getBatchOperations();

export const getAgentSpawn = () =>
  featuresConfigLoader.getAgentSpawn();
