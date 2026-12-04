import type { ExportProposalsRunInput } from './useExportProposalsRun';

export type ProposalExportScopeChoice = 'all' | 'selected';

export interface ProposalExportScope {
  choice: ProposalExportScopeChoice;
  pickedIds: ReadonlySet<string>;
}

export const DEFAULT_PROPOSAL_EXPORT_SCOPE: ProposalExportScope = {
  choice: 'all',
  pickedIds: new Set(),
};

export function getProposalScopeInput(
  scope: ProposalExportScope,
): Pick<ExportProposalsRunInput, 'proposalIds'> {
  if (scope.choice === 'all') {
    return {};
  }
  return { proposalIds: [...scope.pickedIds] };
}
