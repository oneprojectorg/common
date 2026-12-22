'use client';

import { trpc } from '@op/api/client';

/**
 * The viewer's enrolment for the decision's current phase. Suspends, like
 * the proposal list's own read of it (`useProposalFilters`), which has
 * already put it in the cache by the time the ballot mounts.
 */
export const useVoterEnrolmentStatus = (instanceId: string) => {
  const [{ rule, enrolment }] =
    trpc.decision.getVoterEnrolment.useSuspenseQuery({
      processInstanceId: instanceId,
    });

  return {
    rule,
    enrolment,
    /** The phase asks voters to register, and this viewer has not finished. */
    needsEnrolment: rule !== null && enrolment?.step !== 'enrolled',
  };
};
