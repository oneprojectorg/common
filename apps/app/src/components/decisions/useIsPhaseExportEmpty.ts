'use client';

import { trpc } from '@op/api/client';
import { ProposalStatus } from '@op/api/encoders';

/**
 * `isListEmpty` comes from the list's unfiltered count. The list leaves out
 * rejected proposals and the export does not, so an empty list asks for them.
 */
export function useIsPhaseExportEmpty({
  processInstanceId,
  phaseId,
  isListEmpty,
}: {
  processInstanceId: string;
  /** The phase the export reads. */
  phaseId: string;
  isListEmpty: boolean;
}): boolean {
  const { data: rejectedData, isError } = trpc.decision.listProposals.useQuery(
    { processInstanceId, phaseId, status: ProposalStatus.REJECTED, limit: 1 },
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
