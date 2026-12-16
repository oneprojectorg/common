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
            </PrintSection>
          ))}
        </PrintDocument>
      </PrintLayoutProvider>
    </Suspense>
  </ErrorBoundary>
);

const PAGE_MARGIN = '16mm';
