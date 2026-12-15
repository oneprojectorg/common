import type { ExportProposalsRunInput } from '../useExportProposalsRun';

export type ProposalExportScopeChoice = 'all' | 'selected';

export interface ProposalExportScope {
  choice: ProposalExportScopeChoice;
  pickedIds: ReadonlySet<string>;
}

export const DEFAULT_PROPOSAL_EXPORT_SCOPE: ProposalExportScope = {
  choice: 'all',
  pickedIds: new Set(),
};

export function getProposalScopeInput({
  scope,
  phaseId,
}: {
  scope: ProposalExportScope;
  phaseId: string;
}): Pick<ExportProposalsRunInput, 'scope'> {
  if (scope.choice === 'all') {
    return { scope: { type: 'phase', phaseId } };
  }
  return { scope: { type: 'proposals', proposalIds: [...scope.pickedIds] } };
}
