import { type Proposal, normalizeProposalCategories } from '@op/common/client';

import { formatBudget } from '@/components/decisions/BudgetDisplay';
import {
  type ProposalSystemFieldSource,
  resolveProposalSystemFields,
} from '@/components/decisions/proposalContentUtils';

/** The fields of a proposal that its project actions read. */
export type ProjectSourceProposal = ProposalSystemFieldSource &
  Pick<Proposal, 'id' | 'submittedBy'> & {
    profile: Pick<Proposal['profile'], 'name'>;
  };

/** A picked proposal as the setup sheets list it. */
export type ProposalRow = {
  id: string;
  title: string;
  /** The organization that submitted it, else its categories. Empty when it has neither. */
  description: string;
  /** Null when the proposal asks for no amount. */
  amount: string | null;
};

/** The proposal's title as its card shows it, else `untitled`. */
export const getProposalTitle = ({
  proposal,
  untitled,
}: {
  proposal: ProjectSourceProposal;
  untitled: string;
}): string =>
  resolveProposalSystemFields(proposal).title ||
  proposal.profile.name ||
  untitled;

export const getProposalRow = ({
  proposal,
  submitterOrganizationName,
  untitled,
}: {
  proposal: ProjectSourceProposal;
  /** Omit when a person submitted the proposal. */
  submitterOrganizationName?: string;
  untitled: string;
}): ProposalRow => {
  const { budget, category } = resolveProposalSystemFields(proposal);
  const submitter = proposal.submittedBy?.isAnonymous
    ? undefined
    : submitterOrganizationName;

  return {
    id: proposal.id,
    title: getProposalTitle({ proposal, untitled }),
    description: submitter || normalizeProposalCategories(category).join(', '),
    amount: formatBudget(budget),
  };
};
