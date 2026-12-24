// review-row-actions.template.ts: Overlay 2 pure truth-table / transition predicate (#1465).
// Copy to src/lib/review-row-actions.ts. Pure TypeScript: zero store, hook, or component imports.
// Components never branch in JSX on row fields directly; they render from the result of
// getReviewRowActions(), so desktop, mobile, and modal views share one decision.

export interface ReviewRowInput {
  recipientFlag?: boolean;
  senderFlag?: boolean;
  qualityCode?: number | null;
}

export interface ReviewRowActionOptions {
  isReadyTab: boolean;
  isAcknowledged: boolean;
  overrideAllowed: boolean;
  tab: string;
  hasApproveHandler: boolean;
}

export interface ReviewRowActions {
  showWarningNotice: boolean;
  showApproveButton: boolean;
  showOverrideButton: boolean;
}

const BLOCKED_QUALITY_CODE = 99;

export function canRowUseOverride(row: ReviewRowInput): boolean {
  return row.recipientFlag !== true && row.senderFlag !== true && row.qualityCode !== BLOCKED_QUALITY_CODE;
}

// Truth table:
//   ready tab            -> no notice, no approve, no override
//   sensitive flag       -> warning notice (outside the ready tab)
//   recipient flag       -> approve button when a handler exists (outside the ready tab)
//   override allowed     -> override button unless acknowledged, blocked, or on the 'missing' tab
export function getReviewRowActions(row: ReviewRowInput, opts: ReviewRowActionOptions): ReviewRowActions {
  const hasSensitiveFlag = row.recipientFlag === true || row.senderFlag === true;
  return {
    showWarningNotice: !opts.isReadyTab && hasSensitiveFlag,
    showApproveButton: !opts.isReadyTab && row.recipientFlag === true && opts.hasApproveHandler,
    showOverrideButton:
      !opts.isReadyTab &&
      !opts.isAcknowledged &&
      opts.overrideAllowed &&
      canRowUseOverride(row) &&
      opts.tab !== 'missing',
  };
}
