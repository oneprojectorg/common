'use client';

import {
  OVERALL_RECOMMENDATION_KEY,
  type ProposalWithSubmittedReviews,
  type FormJsonSchema,
  type SubmittedReviewItem,
  getRubricScoringInfo,
} from '@op/common/client';
import { useMemo } from 'react';

import { ReviewerDetail } from './ReviewerDetail';
import { ReviewerList } from './ReviewerList';

export interface RubricSummary {
  totalPoints: number;
  hasScoring: boolean;
  hasOverallRecommendation: boolean;
}

/** The viewer's own assignment for this proposal, when they hold one. */
export interface OwnReviewEntry {
  /** Matched against each row's reviewer to mark it "(You)". */
  profileId: string;
  hasSubmitted: boolean;
  onOpenForm: () => void;
}

/** Where a reminder from the panel goes; set only when one can be sent. */
export interface ReminderScope {
  processInstanceId: string;
  phaseId: string;
}

interface ReviewsPanelProps {
  proposalWithReviews: ProposalWithSubmittedReviews;
  reviewFormSchema: FormJsonSchema | null;
  selectedAssignmentId: string | null;
  onSelectAssignment: (assignmentId: string | null) => void;
  /** When set, that reviewer's review is omitted from the list and detail. */
  excludeProfileId?: string;
  /**
   * Reviewer-facing mode: hides the "Review Summary" header, the
   * submitted-count line and the admin-only mixed-version banner.
   */
  hideSummaryHeader?: boolean;
  /**
   * Header text; defaults to "Review Summary". `null` keeps only the count
   * line, for a container that already names the panel.
   */
  title?: string | null;
  ownReview?: OwnReviewEntry;
  reminderScope?: ReminderScope;
}

export function ReviewsPanel({
  proposalWithReviews,
  reviewFormSchema,
  selectedAssignmentId,
  onSelectAssignment,
  excludeProfileId,
  hideSummaryHeader,
  title,
  ownReview,
  reminderScope,
}: ReviewsPanelProps) {
  const rubricSummary = useMemo<RubricSummary>(() => {
    if (!reviewFormSchema) {
      return {
        totalPoints: 0,
        hasScoring: false,
        hasOverallRecommendation: false,
      };
    }
    const info = getRubricScoringInfo(reviewFormSchema);
    const hasOverallRecommendation = Boolean(
      reviewFormSchema.properties?.[OVERALL_RECOMMENDATION_KEY],
    );
    return {
      totalPoints: info.totalPoints,
      hasScoring: info.criteria.some((c) => c.scored),
      hasOverallRecommendation,
    };
  }, [reviewFormSchema]);

  const visibleReviews = useMemo<SubmittedReviewItem[]>(
    () =>
      excludeProfileId
        ? proposalWithReviews.reviews.filter(
            (r) => r.reviewer.id !== excludeProfileId,
          )
        : proposalWithReviews.reviews,
    [proposalWithReviews.reviews, excludeProfileId],
  );

  const selectedReview = selectedAssignmentId
    ? (visibleReviews.find(
        (r) => r.review.assignmentId === selectedAssignmentId,
      ) ?? null)
    : null;

  if (selectedReview && reviewFormSchema) {
    return (
      <ReviewerDetail
        item={selectedReview}
        reviewFormSchema={reviewFormSchema}
        rubricSummary={rubricSummary}
        onBack={() => onSelectAssignment(null)}
      />
    );
  }

  return (
    <ReviewerList
      proposalWithReviews={proposalWithReviews}
      reviews={visibleReviews}
      reviewFormSchema={reviewFormSchema}
      rubricSummary={rubricSummary}
      onSelectAssignment={onSelectAssignment}
      hideSummaryHeader={hideSummaryHeader}
      title={title}
      ownReview={ownReview}
      reminderScope={reminderScope}
    />
  );
}
