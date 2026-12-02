import {
  DEFAULT_CHOSEN_PROPOSAL_EXPORT_FIELD_KEYS,
  type ListedProposalExportField,
  type ProposalExportFieldsChoice,
  getChosenProposalExportFieldKeys,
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
  proposalFields,
}: {
  selection: PhaseExportSelection;
  /** The listed fields of the phase's proposals. */
  proposalFields: ListedProposalExportField[];
}): ExportProposalsRunInput {
  return {
    proposalFields: getChosenProposalExportFieldKeys({
      fields: proposalFields,
      choice: selection.proposalFieldsChoice,
      chosenKeys: selection.chosenProposalFieldKeys,
    }),
  };
}

/** The phase export input, with the reviews only when they are checked. */
export function getReviewPhaseExportInput({
  selection,
  proposalFields,
}: {
  selection: ReviewPhaseExportSelection;
  proposalFields: ListedProposalExportField[];
}): ExportProposalsRunInput {
  const input = getPhaseExportInput({ selection, proposalFields });

  if (selection.includeReviews) {
    input.includeReviews = true;
  }

  return input;
}
