import type { ProposalExportScope } from '@op/core/decisions';

import { listAllProposalIds } from '../listAllProposals';

/** The `listProposals` filter that reads the proposals of an export scope. */
export interface ProposalExportScopeFilter {
  phaseId?: string;
  proposalIds?: string[];
  /** For the `process` scope only: the proposals the set holds, which can be more than `proposalIds`. */
  total?: number;
}

export const getProposalExportScopeFilter = async ({
  processInstanceId,
  scope,
  limit,
}: {
  processInstanceId: string;
  scope: ProposalExportScope;
  /** The most ids the `process` scope reads. */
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
