'use client';

import type { ProposalWithSources } from '@op/common/client';
import { logger } from '@op/logging/client';
import { Header2, Header3 } from '@op/sense/Header';
import { PrintDocument, PrintSection } from '@op/sense/Print';
import { Suspense } from 'react';
import { ErrorBoundary } from 'react-error-boundary';

import { useTranslations } from '@/lib/i18n';

import { PrintLayoutProvider } from './PrintLayoutProvider';
import { ProposalPreview } from './ProposalPreview';

type ProposalSource = NonNullable<ProposalWithSources['sources']>[number];

interface ProposalsPrintProps {
  proposals: ProposalWithSources[];
  /** Called one time after mount, when the fonts and images are ready to print. */
  onReady: () => void;
  /** Called when the proposals cannot render. `onReady` does not follow. */
  onError: (error: unknown) => void;
}

/**
 * The proposals of one print, each from a new page: hidden on screen, and the
 * only content of the page in print. It does not open the print dialog; the
 * caller does, after `onReady`.
 */
export const ProposalsPrint = ({
  proposals,
  onReady,
  onError,
}: ProposalsPrintProps) => (
  <ErrorBoundary fallback={null} onError={onError}>
    {/* Outside the document: it reports ready for the content it mounts with. */}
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
                <ProposalSourcesPrint sources={proposal.sources} />
              ) : null}
            </PrintSection>
          ))}
        </PrintDocument>
      </PrintLayoutProvider>
    </Suspense>
  </ErrorBoundary>
);

const PAGE_MARGIN = '16mm';

const ProposalSourcesPrint = ({ sources }: { sources: ProposalSource[] }) => {
  const t = useTranslations('decisions');

  return (
    <div className="mt-10 flex flex-col gap-10 border-t pt-10">
      <Header2 className="text-title">
        {t('proposals.exportPdfSourcesHeading', { count: sources.length })}
      </Header2>
      {sources.map(({ proposal, reviews }) => (
        <div key={proposal.id} className="flex flex-col gap-6 border-s-2 ps-6">
          <ProposalPreview proposal={proposal} />
          {reviews ? <SourceReviewsPrint reviews={reviews} /> : null}
        </div>
      ))}
    </div>
  );
};

const SourceReviewsPrint = ({
  reviews,
}: {
  reviews: NonNullable<ProposalSource['reviews']>;
}) => {
  const t = useTranslations('decisions');

  return (
    <div className="flex flex-col gap-4">
      <Header3 className="text-label">
        {t('proposals.exportPdfReviewsHeading', { count: reviews.length })}
      </Header3>
      {reviews.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t('proposals.exportPdfNoReviews')}
        </p>
      ) : (
        reviews.map((review, reviewIndex) => (
          <div
            key={reviewIndex}
            className="flex break-inside-avoid flex-col gap-2 rounded-md border p-4"
          >
            <p className="text-sm text-muted-foreground">
              <bdi>{review.phaseName}</bdi>
            </p>
            <dl className="flex flex-col gap-1 text-sm">
              {review.answers.map(({ question, answer }, answerIndex) => (
                <div key={answerIndex}>
                  <dt className="inline font-strong">
                    <bdi>{question}</bdi>:{' '}
                  </dt>
                  <dd className="inline whitespace-pre-line">
                    <bdi>{answer}</bdi>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))
      )}
    </div>
  );
};
