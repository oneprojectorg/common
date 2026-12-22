'use client';

import { trpc } from '@op/api/client';

/**
 * The viewer's enrolment for the decision's current phase. A non-suspense
 * read, so the ballot can stay read-only while it loads rather than suspend
 * the whole proposal list.
 */
export const useVoterEnrolmentStatus = (instanceId: string) => {
  const { data, isPending } = trpc.decision.getVoterEnrolment.useQuery({
    processInstanceId: instanceId,
  });

  const rule = data?.rule ?? null;
  const enrolment = data?.enrolment ?? null;

  return {
    isPending,
    rule,
    enrolment,
    /** The phase asks voters to register, and this viewer has not finished. */
    needsEnrolment: rule !== null && enrolment?.step !== 'enrolled',
  };
};
