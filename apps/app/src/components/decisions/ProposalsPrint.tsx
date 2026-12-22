'use client';

import type { Proposal } from '@op/common/client';
import { logger } from '@op/logging/client';
import { PrintDocument, PrintSection } from '@op/sense/Print';
import { Suspense } from 'react';
import { ErrorBoundary } from 'react-error-boundary';

import { PrintLayoutProvider } from './PrintLayoutProvider';
import { ProposalPreview } from './ProposalPreview';

interface ProposalsPrintProps {
  proposals: Proposal[];
  onReady: () => void;
  onError: (error: unknown) => void;
}

export const ProposalsPrint = ({
  proposals,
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
            </PrintSection>
          ))}
        </PrintDocument>
      </PrintLayoutProvider>
    </Suspense>
  </ErrorBoundary>
);

const PAGE_MARGIN = '16mm';
