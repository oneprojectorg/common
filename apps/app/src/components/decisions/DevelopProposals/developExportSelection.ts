import type { ProposalTemplateSchema } from '@op/common/client';

import {
  DEFAULT_CHOSEN_PROPOSAL_EXPORT_FIELD_KEYS,
  type ProposalExportFieldsChoice,
  getExportedProposalFieldKeys,
} from '../proposalExportFields';
import type { ExportProposalsRunInput } from '../useExportProposalsRun';

export interface DevelopExportSelection {
  includeSources: boolean;
  /** Only `true` together with `includeSources`. */
  includeReviews: boolean;
  proposalFieldsChoice: ProposalExportFieldsChoice;
  /** Kept while the choice is `all`, so choosing fields again restores them. */
  chosenProposalFieldKeys: ReadonlySet<string>;
}

export const DEFAULT_DEVELOP_EXPORT_SELECTION: DevelopExportSelection = {
  includeSources: true,
  includeReviews: true,
  proposalFieldsChoice: 'all',
  chosenProposalFieldKeys: DEFAULT_CHOSEN_PROPOSAL_EXPORT_FIELD_KEYS,
};

/**
 * A contributing proposal always carries all its fields. Without the reviews
 * the file carries no review answers either.
 */
export function getDevelopExportInput({
  selection,
  proposalTemplate,
}: {
  selection: DevelopExportSelection;
  proposalTemplate: ProposalTemplateSchema | null | undefined;
}): ExportProposalsRunInput {
  const input: ExportProposalsRunInput = {
    proposalFields: getExportedProposalFieldKeys({
      proposalTemplate,
      choice: selection.proposalFieldsChoice,
      chosenKeys: selection.chosenProposalFieldKeys,
    }),
  };

  if (selection.includeSources) {
    input.includeSources = true;
  }
  if (selection.includeReviews) {
    input.includeReviews = true;
  } else {
    input.reviewFields = [];
  }

  return input;
}
