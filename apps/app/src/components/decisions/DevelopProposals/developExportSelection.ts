import {
  type ListedProposalExportField,
  type ProposalExportFieldsChoice,
  getChosenProposalExportFieldKeys,
} from '../proposalExportFields';
import type { ExportProposalsRunInput } from '../useExportProposalsRun';

export interface DevelopExportSelection {
  includeSources: boolean;
  /** Only `true` together with `includeSources`. */
  includeReviews: boolean;
  sourceFieldsChoice: ProposalExportFieldsChoice;
  /** Kept while the choice is `all`, so choosing fields again restores them. */
  chosenSourceFieldKeys: ReadonlySet<string>;
}

export const DEFAULT_DEVELOP_EXPORT_SELECTION: DevelopExportSelection = {
  includeSources: true,
  includeReviews: true,
  sourceFieldsChoice: 'all',
  chosenSourceFieldKeys: new Set(['title', 'description']),
};

/** The export input for a selection. A flag is sent only when it is on. */
export function getDevelopExportInput({
  selection,
  sourceFields,
}: {
  selection: DevelopExportSelection;
  /** The listed fields of a contributing proposal. */
  sourceFields: ListedProposalExportField[];
}): ExportProposalsRunInput {
  const input: ExportProposalsRunInput = {};

  if (selection.includeSources) {
    input.includeSources = true;
    input.sourceFields = getChosenProposalExportFieldKeys({
      fields: sourceFields,
      choice: selection.sourceFieldsChoice,
      chosenKeys: selection.chosenSourceFieldKeys,
    });
  }
  if (selection.includeReviews) {
    input.includeReviews = true;
  }

  return input;
}
