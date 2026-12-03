import type { ProposalTemplateSchema } from '@op/common/client';

import {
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
  chosenProposalFieldKeys: new Set(['title', 'description']),
};

/**
 * The export input for a selection. A flag is sent only when it is on, and a
 * contributing proposal always carries all its fields.
 */
export function getDevelopExportInput({
  selection,
  proposalTemplate,
}: {
  selection: DevelopExportSelection;
  /** The template of the developed proposals. */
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
  }

  return input;
}
