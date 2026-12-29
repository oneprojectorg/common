'use client';

import { trpc } from '@op/api/client';

// `useProposalFilters` has already cached this by the time the ballot mounts.
export const useVoterEnrolmentStatus = (instanceId: string) => {
  const [{ rule, enrolment }] =
    trpc.decision.getVoterEnrolment.useSuspenseQuery({
      processInstanceId: instanceId,
    });

  return {
    rule,
    enrolment,
    needsEnrolment: rule !== null && enrolment?.step !== 'enrolled',
  };
};
