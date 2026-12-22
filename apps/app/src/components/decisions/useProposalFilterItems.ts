'use client';

import { isolateBidi } from '@/utils/isolateBidi';
import { ProposalFilter } from '@op/api/encoders';

import { useTranslations } from '@/lib/i18n';

import type {
  ProposalFilterItem,
  ProposalStatusFilter,
} from './proposalFilterQuery';
import type { EnrolledTerm } from './voterEnrolment/enrolledTerm';

export const useProposalFilterItems = ({
  hasVoted,
  currentProfileId,
  enrolledTerm,
}: {
  hasVoted: boolean;
  currentProfileId: string | undefined;
  /** Set only on a voting phase where the voter enrolled with a term. */
  enrolledTerm: EnrolledTerm | null;
}): ProposalFilterItem[] => {
  const t = useTranslations('decisions.proposals');

  return [
    // First: on the ballot it is where an enrolled voter starts.
    ...(enrolledTerm
      ? [
          {
            id: ProposalFilter.MY_CATEGORY,
            label: t('myCategoryOption', {
              term: isolateBidi(enrolledTerm.label),
            }),
          },
        ]
      : []),
    {
      id: ProposalFilter.ALL,
      label: t('allProposalsOption'),
    },
    {
      id: ProposalFilter.MY_PROPOSALS,
      label: t('myProposalsOption'),
      isDisabled: !currentProfileId,
    },
    ...(hasVoted
      ? [
          {
            id: ProposalFilter.MY_BALLOT,
            label: t('myBallotOption'),
            isDisabled: !currentProfileId,
          },
        ]
      : []),
    {
      id: ProposalFilter.LIKED,
      label: t('likedOption'),
      isDisabled: !currentProfileId,
    },
    {
      id: ProposalFilter.REJECTED,
      label: t('notAdvancedStatus'),
    },
  ];
};

// Copy is the review queue's, which already names the same concept.
export const useProposalStatusItems = ({
  currentProfileId,
}: {
  currentProfileId: string | undefined;
}): {
  id: ProposalStatusFilter;
  label: string;
}[] => {
  const t = useTranslations('decisions');

  return [
    { id: 'all', label: t('review.allStatusesOption') },
    { id: 'not-advanced', label: t('proposals.notAdvancedStatus') },
    // Likes are the reader's own, so there is nothing to show without a profile.
    ...(currentProfileId
      ? [{ id: 'liked' as const, label: t('proposals.likedOption') }]
      : []),
  ];
};
