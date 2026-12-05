'use client';

import { trpc } from '@op/api/client';
import type { Proposal } from '@op/common/client';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';
import { useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { PDF_EXPORT_MAX_PROPOSALS } from './proposalExportFormat';
import type { ExportProposalsRunState } from './useExportProposalsRun';

interface PrintProposalsRun {
  run: ExportProposalsRunState;
  /** The proposals to lay out for print. Null when no print is under way. */
  proposals: Proposal[] | null;
  /** Opens the browser's print dialog; call it when the proposals are laid out. */
  handlePrintReady: () => void;
}

/**
 * The PDF export as a run of the export dialog: it loads the proposals in
 * full, and the browser prints them, where the admin can save a PDF.
 */
export function usePrintProposalsRun({
  processInstanceId,
  proposalIds,
  isOverLimit,
}: {
  processInstanceId: string;
  /** Absent: the current phase's proposals, as the CSV export reads them. */
  proposalIds?: string[];
  /** The scope holds more proposals than a PDF prints, so the run cannot start. */
  isOverLimit: boolean;
}): PrintProposalsRun {
  const t = useTranslations();
  const utils = trpc.useUtils();
  const [isPrinting, setIsPrinting] = useState(false);
  const [proposals, setProposals] = useState<Proposal[] | null>(null);

  const finishPrint = () => {
    setProposals(null);
    setIsPrinting(false);
  };

  const startPrint = async () => {
    setIsPrinting(true);

    try {
      const page = await utils.decision.listProposalsWithContent.fetch({
        processInstanceId,
        proposalIds,
        limit: PDF_EXPORT_MAX_PROPOSALS,
      });

      // The phase grew past the limit after the dialog counted it.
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

  const run: ExportProposalsRunState = isPrinting
    ? { status: 'running', isStarting: false, progress: 'pending' }
    : {
        status: 'idle',
        isStarting: false,
        start: isOverLimit ? undefined : () => void startPrint(),
      };

  return { run, proposals, handlePrintReady };
}
