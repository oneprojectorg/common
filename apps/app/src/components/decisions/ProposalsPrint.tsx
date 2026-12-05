'use client';

import { waitForPrintAssets } from '@/utils/waitForPrintAssets';
import type { Proposal } from '@op/common/client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { PrintLayoutProvider } from './PrintLayoutProvider';
import { ProposalPreview } from './ProposalPreview';

interface ProposalsPrintProps {
  proposals: Proposal[];
  /** Called one time after mount, when the fonts and images are ready to print. */
  onReady: () => void;
}

/**
 * The proposals of one print, each from a new page: hidden on screen, and the
 * only content of the page in print. It does not open the print dialog; the
 * caller does, after `onReady`. Mount it only in the browser.
 */
export const ProposalsPrint = ({ proposals, onReady }: ProposalsPrintProps) => {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const onReadyRef = useRef(onReady);

  useEffect(() => {
    onReadyRef.current = onReady;
  });

  useEffect(() => {
    // An unnamed @page rule applies to the whole document, so it exists only
    // while the proposals do. Safari does not support a named page.
    const pageRule = document.createElement('style');
    pageRule.textContent = PAGE_RULE;
    document.head.append(pageRule);

    return () => {
      pageRule.remove();
    };
  }, []);

  useEffect(() => {
    if (container === null) {
      return;
    }

    let isCurrent = true;

    void waitForPrintAssets(container).then(() => {
      if (isCurrent) {
        onReadyRef.current();
      }
    });

    return () => {
      isCurrent = false;
    };
  }, [container]);

  return createPortal(
    <PrintLayoutProvider>
      <div ref={setContainer} className="proposals-print" aria-hidden>
        {proposals.map((proposal) => (
          <article key={proposal.id} className="proposals-print-page">
            <ProposalPreview proposal={proposal} />
          </article>
        ))}
      </div>
    </PrintLayoutProvider>,
    document.body,
  );
};

const PAGE_RULE = '@page { margin: 16mm; }';
