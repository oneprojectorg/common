import type { ProposalTemplateSchema } from '@op/common/client';

import {
  DEFAULT_CHOSEN_PROPOSAL_EXPORT_FIELD_KEYS,
  type ProposalExportFieldsChoice,
  getExportedProposalFieldKeys,
} from './proposalExportFields';
import type { ExportProposalsRunInput } from './useExportProposalsRun';

export interface PhaseExportSelection {
  proposalFieldsChoice: ProposalExportFieldsChoice;
  /** Kept while the choice is `all`, so choosing fields again restores them. */
  chosenProposalFieldKeys: ReadonlySet<string>;
}

export interface ReviewPhaseExportSelection extends PhaseExportSelection {
  includeReviews: boolean;
}

export const DEFAULT_PHASE_EXPORT_SELECTION: PhaseExportSelection = {
  proposalFieldsChoice: 'all',
  chosenProposalFieldKeys: DEFAULT_CHOSEN_PROPOSAL_EXPORT_FIELD_KEYS,
};

export const DEFAULT_REVIEW_PHASE_EXPORT_SELECTION: ReviewPhaseExportSelection =
  { ...DEFAULT_PHASE_EXPORT_SELECTION, includeReviews: true };

/** The export input for a selection of the phase's proposal fields. */
export function getPhaseExportInput({
  selection,
  proposalTemplate,
}: {
  selection: PhaseExportSelection;
  /** The template of the phase's proposals. */
  proposalTemplate: ProposalTemplateSchema | null | undefined;
}): ExportProposalsRunInput {
  return {
    proposalFields: getExportedProposalFieldKeys({
      proposalTemplate,
      choice: selection.proposalFieldsChoice,
      chosenKeys: selection.chosenProposalFieldKeys,
    }),
  };
}

/**
 * The phase export input, with the reviews only when they are checked. Without
 * them the file carries no review answers either.
 */
export function getReviewPhaseExportInput({
  selection,
  proposalTemplate,
}: {
  selection: ReviewPhaseExportSelection;
  proposalTemplate: ProposalTemplateSchema | null | undefined;
}): ExportProposalsRunInput {
  const input = getPhaseExportInput({ selection, proposalTemplate });

  if (selection.includeReviews) {
    input.includeReviews = true;
  } else {
    input.reviewFields = [];
  }

  return input;
}
