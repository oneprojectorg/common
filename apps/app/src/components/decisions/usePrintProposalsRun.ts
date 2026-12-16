'use client';

import { trpc } from '@op/api/client';
import type { ProposalWithSources } from '@op/common/client';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';
import { useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { PDF_EXPORT_MAX_PROPOSALS } from './proposalExportFormat';
import type {
  ExportProposalsRunInput,
  ExportProposalsRunState,
} from './useExportProposalsRun';

interface PrintProposalsRun {
  run: ExportProposalsRunState;
  /** The proposals to lay out for print. Null when no print is under way. */
  proposals: ProposalWithSources[] | null;
  /** Opens the browser's print dialog; call it when the proposals are laid out. */
  handlePrintReady: () => void;
  /** Ends the run with an error; call it when the proposals cannot be laid out. */
  handlePrintError: (error: unknown) => void;
}

/**
 * The PDF export as a run of the export dialog: it loads the proposals in
 * full, and the browser prints them, where the admin can save a PDF.
 */
export function usePrintProposalsRun({
  processInstanceId,
  scope,
  includeSources,
  includeReviews,
  isOverLimit,
}: {
  processInstanceId: string;
  /** The same scope as the CSV export of the dialog. */
  scope: ExportProposalsRunInput['scope'];
  /** Under each proposal, the proposals it was developed from. */
  includeSources?: boolean;
  /** Under each source, its submitted reviews. */
  includeReviews?: boolean;
  /** The scope holds more proposals than a PDF prints, so the run cannot start. */
  isOverLimit: boolean;
}): PrintProposalsRun {
  const t = useTranslations();
  const utils = trpc.useUtils();
  const [isPrinting, setIsPrinting] = useState(false);
  const [proposals, setProposals] = useState<ProposalWithSources[] | null>(
    null,
  );

  const finishPrint = () => {
    setProposals(null);
    setIsPrinting(false);
  };

  const startPrint = async () => {
    setIsPrinting(true);

    try {
      const page = await utils.decision.listProposalsWithContent.fetch({
        processInstanceId,
        scope,
        includeSources,
        includeReviews,
        limit: PDF_EXPORT_MAX_PROPOSALS,
      });

      // The scope grew past the limit after the dialog counted it.
      if (page.next !== null) {
        toast.error(
          t('decisions.proposals.exportPdfLimitNotice', {
            max: PDF_EXPORT_MAX_PROPOSALS,
          }),
        );
        setIsPrinting(false);
        return;
      }

      setProposals(page.items);
    } catch (error) {
      logger.error('Failed to load proposals to print', { error });
      toast.error(t('decisions.proposals.exportPrintError'));
      setIsPrinting(false);
    }
  };

  const handlePrintReady = () => {
    // Not all browsers block on `print()`, so the proposals stay until the
    // dialog closes.
    window.addEventListener('afterprint', finishPrint, { once: true });
    window.print();
  };

  const handlePrintError = (error: unknown) => {
    logger.error('Failed to lay out proposals to print', { error });
    toast.error(t('decisions.proposals.exportPrintError'));
    finishPrint();
  };

  const run: ExportProposalsRunState = isPrinting
    ? { status: 'running', isStarting: false, progress: 'pending' }
    : {
        status: 'idle',
        isStarting: false,
        start: isOverLimit ? undefined : () => void startPrint(),
      };

  return { run, proposals, handlePrintReady, handlePrintError };
}
