/**
 * Codex context types (leaf module).
 *
 * CodexTerm and CodexContext live here so both context-loader.ts and
 * utils/codex-parser.ts can depend on them without a circular import (#1477).
 * context-loader.ts re-exports both for backward compatibility.
 */

/**
 * Codex term structure
 */
export interface CodexTerm {
  number: number;
  description: string;
  category: "core" | "extended" | "architecture" | "advanced";
  zeroTolerance?: boolean;
  enforcementLevel?: "low" | "medium" | "high" | "blocking";
}

/**
 * Parsed codex context
 */
export interface CodexContext {
  version: string;
  lastUpdated: string;
  terms: Map<number, CodexTerm>;
  interweaves: string[];
  lenses: string[];
  principles: string[];
  antiPatterns: string[];
  validationCriteria: Record<string, boolean>;
  frameworkAlignment: Record<string, string>;
  errorPreventionTarget: number;
}
