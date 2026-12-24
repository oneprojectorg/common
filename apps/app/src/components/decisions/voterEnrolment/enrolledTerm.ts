import type { RouterOutput } from '@op/api/client';
import type { Proposal } from '@op/common/client';

export type VoterEnrolmentState = RouterOutput['decision']['getVoterEnrolment'];

/** The taxonomy term a voter is enrolled under, by id and display label. */
export interface EnrolledTerm {
  id: string;
  label: string;
}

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

/**
 * Whether the ballot refuses this proposal: the voter holds a term, and the
 * proposal is not in that category. `submitVote` refuses a ballot with such
 * a pick, so the card must not take it. Proposals carry their category
 * labels, and a term is linked from the same label (see
 * `linkProposalCategories`), so the label is the join.
 */
export const isOutsideEnrolledTerm = ({
  proposal,
  term,
}: {
  proposal: Pick<Proposal, 'proposalData'>;
  term: EnrolledTerm | null;
}): boolean =>
  term !== null && !proposal.proposalData.category.includes(term.label);
