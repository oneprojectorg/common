import {
  DEFAULT_CHOSEN_PROPOSAL_EXPORT_FIELD_KEYS,
  type ProposalExportFieldsChoice,
  getExportedProposalFieldKeys,
} from './proposalExportFields';
import {
  DEFAULT_PROPOSAL_EXPORT_SCOPE,
  type ProposalExportAllScope,
  type ProposalExportScope,
  getProposalScopeInput,
} from './proposals/proposalExportScope';
import type { ExportProposalsRunInput } from './useExportProposalsRun';

export interface PhaseExportSelection {
  proposalScope: ProposalExportScope;
  proposalFieldsChoice: ProposalExportFieldsChoice;
  /** Kept while the choice is `all`, so choosing fields again restores them. */
  chosenProposalFieldKeys: ReadonlySet<string>;
}

export interface ReviewPhaseExportSelection extends PhaseExportSelection {
  includeReviews: boolean;
}

export const DEFAULT_PHASE_EXPORT_SELECTION: PhaseExportSelection = {
  proposalScope: DEFAULT_PROPOSAL_EXPORT_SCOPE,
  proposalFieldsChoice: 'all',
  chosenProposalFieldKeys: DEFAULT_CHOSEN_PROPOSAL_EXPORT_FIELD_KEYS,
};

export const DEFAULT_REVIEW_PHASE_EXPORT_SELECTION: ReviewPhaseExportSelection =
  { ...DEFAULT_PHASE_EXPORT_SELECTION, includeReviews: true };

// Leaving `reviewFields` out exports every review, and this dialog offers none.
export function getPhaseExportInput({
  selection,
  phaseId,
  exportScope,
}: {
  selection: PhaseExportSelection;
  phaseId: string;
  exportScope?: ProposalExportAllScope;
}): ExportProposalsRunInput {
  return {
    ...getProposalScopeInput({
      scope: selection.proposalScope,
      phaseId,
      exportScope,
    }),
    proposalFields: getChosenProposalFields(selection),
    reviewFields: [],
  };
}

export function getReviewPhaseExportInput({
  selection,
  phaseId,
}: {
  selection: ReviewPhaseExportSelection;
  phaseId: string;
}): ExportProposalsRunInput {
  const input = {
    ...getProposalScopeInput({ scope: selection.proposalScope, phaseId }),
    proposalFields: getChosenProposalFields(selection),
  };

  if (selection.includeReviews) {
    return { ...input, includeReviews: true };
  }
  return { ...input, reviewFields: [] };
}

function getChosenProposalFields(selection: PhaseExportSelection) {
  return getExportedProposalFieldKeys({
    choice: selection.proposalFieldsChoice,
    chosenKeys: selection.chosenProposalFieldKeys,
  });
}
