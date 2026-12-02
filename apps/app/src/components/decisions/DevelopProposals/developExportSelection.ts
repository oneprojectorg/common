import type { ExportProposalsRunInput } from '../useExportProposalsRun';

export interface DevelopExportSelection {
  includeSources: boolean;
  /** Only `true` together with `includeSources`. */
  includeReviews: boolean;
}

export const DEFAULT_DEVELOP_EXPORT_SELECTION: DevelopExportSelection = {
  includeSources: true,
  includeReviews: true,
};

/** The export input for a selection. A flag is sent only when it is on. */
export function getDevelopExportInput(
  selection: DevelopExportSelection,
): ExportProposalsRunInput {
  const input: ExportProposalsRunInput = {};

  if (selection.includeSources) {
    input.includeSources = true;
  }
  if (selection.includeReviews) {
    input.includeReviews = true;
  }

  return input;
}
