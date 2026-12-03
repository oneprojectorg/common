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

// Leaving `reviewFields` out exports every review, and this dialog offers none.
export function getPhaseExportInput({
  selection,
}: {
  selection: PhaseExportSelection;
}): ExportProposalsRunInput {
  return {
    proposalFields: getChosenProposalFields(selection),
    reviewFields: [],
  };
}

export function getReviewPhaseExportInput({
  selection,
}: {
  selection: ReviewPhaseExportSelection;
}): ExportProposalsRunInput {
  const proposalFields = getChosenProposalFields(selection);

  if (selection.includeReviews) {
    return { proposalFields, includeReviews: true };
  }
  return { proposalFields, reviewFields: [] };
}

function getChosenProposalFields(selection: PhaseExportSelection) {
  return getExportedProposalFieldKeys({
    choice: selection.proposalFieldsChoice,
    chosenKeys: selection.chosenProposalFieldKeys,
  });
}
