'use client';

import type { ProposalWithSources, ReviewPhase } from '@op/common/client';
import { logger } from '@op/logging/client';
import { Header2, Header3, Header4 } from '@op/sense/Header';
import { PrintDocument, PrintSection } from '@op/sense/Print';
import { Suspense } from 'react';
import { ErrorBoundary } from 'react-error-boundary';

import { useTranslations } from '@/lib/i18n';

import { PrintLayoutProvider } from './PrintLayoutProvider';
import { ProposalPreview } from './ProposalPreview';
import { SubmittedReviewView } from './Review/SubmittedReviewView';

type ProposalSource = NonNullable<ProposalWithSources['sources']>[number];

interface ProposalsPrintProps {
  proposals: ProposalWithSources[];
  reviewPhases: ReviewPhase[];
  onReady: () => void;
  onError: (error: unknown) => void;
}

export const ProposalsPrint = ({
  proposals,
  reviewPhases,
  onReady,
  onError,
}: ProposalsPrintProps) => (
  <ErrorBoundary fallback={null} onError={onError}>
    {/* Outside the document, or `onReady` fires before the content mounts. */}
    <Suspense fallback={null}>
      <PrintLayoutProvider>
        <PrintDocument
          pageMargin={PAGE_MARGIN}
          aria-hidden
          onReady={onReady}
          onAssetError={(error) => {
            logger.warn('A font or image of a printed proposal did not load', {
              error,
            });
          }}
        >
          {proposals.map((proposal) => (
            <PrintSection key={proposal.id}>
              <ProposalPreview proposal={proposal} />
              {proposal.sources && proposal.sources.length > 0 ? (
                <ProposalSourcesPrint
                  sources={proposal.sources}
                  reviewPhases={reviewPhases}
                />
              ) : null}
            </PrintSection>
          ))}
        </PrintDocument>
      </PrintLayoutProvider>
    </Suspense>
  </ErrorBoundary>
);

const PAGE_MARGIN = '16mm';

const ProposalSourcesPrint = ({
  sources,
  reviewPhases,
}: {
  sources: ProposalSource[];
  reviewPhases: ReviewPhase[];
}) => {
  const t = useTranslations('decisions');

  return (
    <div className="mt-10 flex flex-col gap-10 border-t pt-10">
      <Header2 className="break-after-avoid text-title">
        {t('proposals.exportPdfSourcesHeading', { count: sources.length })}
      </Header2>
      {sources.map(({ proposal, reviews }) => (
        <div key={proposal.id} className="flex flex-col gap-10 border-t pt-10">
          <ProposalPreview proposal={proposal} />
          {reviews ? (
            <SourceReviewsPrint reviews={reviews} reviewPhases={reviewPhases} />
          ) : null}
        </div>
      ))}
    </div>
  );
};

const SourceReviewsPrint = ({
  reviews,
  reviewPhases,
}: {
  reviews: NonNullable<ProposalSource['reviews']>;
  reviewPhases: ReviewPhase[];
}) => {
  const t = useTranslations('decisions');
  const reviewsWithPhase = reviews.flatMap(({ phaseId, review }) => {
    const phase = reviewPhases.find(
      (reviewPhase) => reviewPhase.phaseId === phaseId,
    );
    return phase ? [{ phase, review }] : [];
  });

  return (
    <div className="flex flex-col gap-8">
      <Header3 className="break-after-avoid text-title">
        {t('proposals.exportPdfReviewsHeading', {
          count: reviewsWithPhase.length,
        })}
      </Header3>
      {reviewsWithPhase.length === 0 ? (
        <p className="text-muted-foreground">
          {t('proposals.exportPdfNoReviews')}
        </p>
      ) : (
        reviewsWithPhase.map(({ phase, review }) => (
          <div
            key={review.id}
            className="flex flex-col gap-6 border-t pt-8 [&_[data-slot=field]]:break-inside-avoid"
          >
            <Header4 className="break-after-avoid text-label">
              <bdi>{phase.name}</bdi>
            </Header4>
            <SubmittedReviewView
              reviewFormSchema={phase.reviewFormSchema}
              review={review}
            />
          </div>
        ))
      )}
    </div>
  );
};
