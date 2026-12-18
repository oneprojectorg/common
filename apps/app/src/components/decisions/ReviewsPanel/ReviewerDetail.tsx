'use client';

import {
  OVERALL_RECOMMENDATION_KEY,
  type FormJsonSchema,
  type SubmittedReviewItem,
  findSchemaOption,
} from '@op/common/client';
import { Header3 } from '@op/sense/Header';
import { StatusDot } from '@op/sense/StatusDot';

import { ProfileAvatar } from '../../ProfileAvatar';
import { TotalScoreCard } from '../Review/ReviewFormShell';
import { SubmittedReviewView } from '../Review/SubmittedReviewView';
import { useReviewerName } from '../ReviewAssignments/useReviewerAssignments';
import { BackToReviewers } from './BackToReviewers';
import type { RubricSummary } from './ReviewsPanel';
import { recommendationIntent } from './recommendationIntent';

interface ReviewerDetailProps {
  item: SubmittedReviewItem;
  reviewFormSchema: FormJsonSchema;
  rubricSummary: RubricSummary;
  onBack: () => void;
}

export function ReviewerDetail({
  item,
  reviewFormSchema,
  rubricSummary,
  onBack,
}: ReviewerDetailProps) {
  const reviewerName = useReviewerName();
  const shownName = reviewerName(item.reviewer);
  const { hasOverallRecommendation, hasScoring, totalPoints } = rubricSummary;

  const recommendationLabel = (() => {
    if (!hasOverallRecommendation || !item.overallRecommendation) {
      return null;
    }
    const match = findSchemaOption(
      reviewFormSchema.properties?.[OVERALL_RECOMMENDATION_KEY],
      item.overallRecommendation,
    );
    return match?.title ?? item.overallRecommendation;
  })();

  return (
    <div className="flex flex-col gap-6">
      <BackToReviewers onClick={onBack} />

      <div className="flex items-center justify-between border-b border-border pb-4">
        <div className="flex items-center gap-2">
          <ProfileAvatar
            profile={{ ...item.reviewer, name: shownName }}
            alt=""
            withLink={false}
            className="size-6"
          />
          <Header3>{shownName}</Header3>
        </div>
        {(recommendationLabel || hasScoring) && (
          <div className="flex items-center gap-1">
            {recommendationLabel && (
              <StatusDot
                intent={recommendationIntent(item.overallRecommendation)}
              >
                <span className="text-sm">{recommendationLabel}</span>
              </StatusDot>
            )}
            {hasScoring && (
              <span className="text-sm text-muted-foreground">
                ({item.score}/{totalPoints})
              </span>
            )}
          </div>
        )}
      </div>

      <SubmittedReviewView
        reviewFormSchema={reviewFormSchema}
        review={item.review}
        // The same row the live rubric form shows above its feedback block.
        scoreSlot={
          <TotalScoreCard
            reviewFormSchema={reviewFormSchema}
            values={item.review.reviewData.answers}
          />
        }
      />
    </div>
  );
}
