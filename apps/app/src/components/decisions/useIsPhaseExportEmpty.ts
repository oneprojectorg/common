'use client';

import { trpc } from '@op/api/client';
import { ProposalStatus } from '@op/api/encoders';

/**
 * Whether the phase export has nothing to write. `isListEmpty` is the list's
 * unfiltered count, because the export ignores the list's filters. The list
 * leaves out rejected proposals and the export does not, so an empty list asks
 * for them before it counts as empty.
 */
export function useIsPhaseExportEmpty({
  processInstanceId,
  isListEmpty,
}: {
  processInstanceId: string;
  isListEmpty: boolean;
}): boolean {
  const { data: rejectedData, isError } = trpc.decision.listProposals.useQuery(
    { processInstanceId, status: ProposalStatus.REJECTED, limit: 1 },
    {
      enabled: isListEmpty,
      staleTime: 30 * 1000,
      refetchOnMount: 'always',
    },
  );

  return (
    isListEmpty &&
    (rejectedData === undefined ? !isError : rejectedData.total === 0)
  );
}
