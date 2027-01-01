'use client';

import { trpc } from '@op/api/client';
import { useCallback, useMemo } from 'react';

import { useAuthorName } from '../useAuthorName';

export interface ReviewerAssignmentsInput {
  processInstanceId: string;
  phaseId: string;
  reviewerProfileId: string;
}

/** One reviewer's queue in a phase, read by the reviewer page and the reviewer panel. */
export function useReviewerAssignments(input: ReviewerAssignmentsInput) {
  const [data, query] =
    trpc.decision.listReviewerAssignments.useSuspenseInfiniteQuery(input, {
      getNextPageParam: (lastPage) => lastPage.next,
      // An SSR-seeded entry never registers the realtime channel; refetch.
      refetchOnMount: 'always',
    });

  const assignments = useMemo(
    () => data.pages.flatMap((page) => page.items),
    [data.pages],
  );

  return {
    summary: data.pages[0],
    assignments,
    pagination: {
      fetchNextPage: query.fetchNextPage,
      hasNextPage: query.hasNextPage,
      isFetchingNextPage: query.isFetchingNextPage,
    },
  };
}

export type ReviewerAssignmentsPagination = ReturnType<
  typeof useReviewerAssignments
>['pagination'];

export type ReviewerNameFields = {
  id: string;
  name: string | null;
  slug: string | null;
  participantNumber?: number;
};

export type ReviewerNameFormatter = (reviewer: ReviewerNameFields) => string;

export function useReviewerName(): ReviewerNameFormatter {
  const authorName = useAuthorName();
  return useCallback(
    (reviewer) => authorName(reviewer) ?? reviewer.slug ?? reviewer.id,
    [authorName],
  );
}
