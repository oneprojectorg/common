'use client';

import { type RouterOutput, trpc } from '@op/api/client';

export type VoterEnrolmentState = RouterOutput['decision']['getVoterEnrolment'];

/** The taxonomy term a voter is enrolled under, by id and display label. */
export interface EnrolledTerm {
  id: string;
  label: string;
}

/**
 * The viewer's enrolment for a process's voting phase, plus the term it
 * resolved to. Open to logged-out callers, who read `enrolment: null`.
 * Suspends: mount it under the caller's existing Suspense and error
 * boundaries. Writes invalidate `decision.getVoterEnrolment`.
 */
export const useVoterEnrolment = (instanceId: string) => {
  const [state] = trpc.decision.getVoterEnrolment.useSuspenseQuery({
    processInstanceId: instanceId,
  });

  return { ...state, enrolledTerm: getEnrolledTerm(state) };
};

/**
 * The term only once enrolment finished with one; a pending step, or an
 * enrolment without a term, prefilters nothing. Pure, so a caller batching
 * the query with others (see `useProposalFilters`) reads the same answer.
 */
export const getEnrolledTerm = (
  state: VoterEnrolmentState,
): EnrolledTerm | null => {
  const enrolment = state.enrolment;
  // Without a label the tab would read "Proposals in "; a term that lost its
  // label is a data fault, not a voter's choice, so it offers no tab.
  if (
    enrolment?.step !== 'enrolled' ||
    !enrolment.taxonomyTermId ||
    !enrolment.termLabel
  ) {
    return null;
  }

  return { id: enrolment.taxonomyTermId, label: enrolment.termLabel };
};
