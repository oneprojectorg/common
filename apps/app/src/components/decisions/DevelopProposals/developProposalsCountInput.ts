import { ProposalStatus } from '@op/api/encoders';

/**
 * The query input for the phase's unfiltered proposal count. Only `.total` is
 * read, hence `limit: 1`. Every reader uses this one input, so they share one
 * cached request.
 */
export function getDevelopProposalsCountInput({
  processInstanceId,
  phaseId,
}: {
  processInstanceId: string;
  phaseId: string | undefined;
}) {
  return {
    processInstanceId,
    phaseId,
    status: ProposalStatus.SUBMITTED,
    limit: 1,
  };
}
