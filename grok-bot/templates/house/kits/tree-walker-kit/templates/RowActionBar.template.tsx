// RowActionBar.template.tsx: Overlay 2 single shared view component (#1465).
// Copy to src/components/RowActionBar.tsx and render it from every inline, mobile, and modal view.
// The warning notice sits ABOVE the button row, never inside it. The button row is one line
// (single line, no wrapping). Every visibility decision comes from the pure predicate result.
import { getReviewRowActions, type ReviewRowActionOptions, type ReviewRowInput } from './review-row-actions';

export interface RowActionBarProps {
  row: ReviewRowInput;
  opts: ReviewRowActionOptions;
  onApprove?: () => void;
  onOverride?: () => void;
  warningText?: string;
}

export function RowActionBar({ row, opts, onApprove, onOverride, warningText = 'Needs review' }: RowActionBarProps) {
  const actions = getReviewRowActions(row, opts);
  return (
    <div className="flex flex-col gap-1">
      {actions.showWarningNotice && (
        <p role="status" data-warning-banner data-warning-slot="footer">
          {warningText}
        </p>
      )}
      <div className="flex flex-nowrap items-center gap-2">
        {actions.showApproveButton && (
          <button type="button" onClick={onApprove}>
            Approve
          </button>
        )}
        {actions.showOverrideButton && (
          <button type="button" onClick={onOverride}>
            Override
          </button>
        )}
      </div>
    </div>
  );
}
