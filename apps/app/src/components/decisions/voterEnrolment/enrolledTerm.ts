import type { RouterOutput } from '@op/api/client';
import type { Proposal } from '@op/common/client';

export type VoterEnrolmentState = RouterOutput['decision']['getVoterEnrolment'];

export interface EnrolledTerm {
  id: string;
  label: string;
}

export const getEnrolledTerm = (
  state: VoterEnrolmentState,
): EnrolledTerm | null => {
  const enrolment = state.enrolment;
  // A term without a label is a data fault; offer no tab rather than "Proposals in ".
  if (
    enrolment?.step !== 'enrolled' ||
    !enrolment.taxonomyTermId ||
    !enrolment.termLabel
  ) {
    return null;
  }

  return { id: enrolment.taxonomyTermId, label: enrolment.termLabel };
};

// Proposals carry category labels and terms are linked by label (see
// `linkProposalCategories`), so the label is the join.
export const isOutsideEnrolledTerm = ({
  proposal,
  term,
}: {
  proposal: Pick<Proposal, 'proposalData'>;
  term: EnrolledTerm | null;
}): boolean =>
  term !== null && !proposal.proposalData.category.includes(term.label);
