import type { ProposalExportScope } from '@op/core/decisions';

import { listAllProposalIds } from '../listAllProposals';

export interface ProposalExportScopeFilter {
  phaseId?: string;
  proposalIds?: string[];
  total?: number;
}

export const getProposalExportScopeFilter = async ({
  processInstanceId,
  scope,
  limit,
}: {
  processInstanceId: string;
  scope: ProposalExportScope;
  limit: number;
}): Promise<ProposalExportScopeFilter> => {
  if (scope.type === 'phase') {
    return { phaseId: scope.phaseId };
  }
  if (scope.type === 'proposals') {
    return { proposalIds: scope.proposalIds };
  }

  // `listProposals` cannot list across phases, so read the ids with the
  // "All proposals" filter, then load those rows.
  return listAllProposalIds({ processInstanceId, limit });
};
