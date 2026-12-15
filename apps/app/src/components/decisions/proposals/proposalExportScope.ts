import type { ExportProposalsRunInput } from '../useExportProposalsRun';

export type ProposalExportScopeChoice = 'all' | 'selected';

/** What the `all` choice exports. The `selected` choice sends `proposals`. */
export type ProposalExportAllScope = Exclude<
  ExportProposalsRunInput['scope']['type'],
  'proposals'
>;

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
  exportScope = 'phase',
}: {
  scope: ProposalExportScope;
  phaseId: string;
  exportScope?: ProposalExportAllScope;
}): Pick<ExportProposalsRunInput, 'scope'> {
  if (scope.choice === 'all') {
    return exportScope === 'process'
      ? { scope: { type: 'process' } }
      : { scope: { type: 'phase', phaseId } };
  }
  return { scope: { type: 'proposals', proposalIds: [...scope.pickedIds] } };
}
