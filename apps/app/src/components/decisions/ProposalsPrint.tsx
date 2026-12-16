'use client';

import type { ProposalWithSources } from '@op/common/client';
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
  /** The export field keys each proposal prints, as the CSV export takes them. Omit to print every field. */
  proposalFields?: readonly string[];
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
  proposalFields,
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
              <ProposalPreview
                proposal={proposal}
                shownFieldKeys={
                  proposalFields ? new Set(proposalFields) : undefined
                }
              />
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
      <Header2 className="break-after-avoid text-title">
        {t('proposals.exportPdfSourcesHeading', { count: sources.length })}
      </Header2>
      {sources.map(({ proposal, reviews }) => (
        <div key={proposal.id} className="flex flex-col gap-10 border-t pt-10">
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
    <div className="flex flex-col gap-8">
      <Header3 className="break-after-avoid text-title">
        {t('proposals.exportPdfReviewsHeading', { count: reviews.length })}
      </Header3>
      {reviews.length === 0 ? (
        <p className="text-muted-foreground">
          {t('proposals.exportPdfNoReviews')}
        </p>
      ) : (
        reviews.map(({ phaseName, reviewFormSchema, review }) => (
          <div
            key={review.id}
            className="flex flex-col gap-6 border-t pt-8 [&_[data-slot=field]]:break-inside-avoid"
          >
            <Header4 className="break-after-avoid text-label">
              <bdi>{phaseName}</bdi>
            </Header4>
            <SubmittedReviewView
              reviewFormSchema={reviewFormSchema}
              review={review}
            />
          </div>
        ))
      )}
    </div>
  );
};
