'use client';

import { trpc } from '@op/api/client';
import type {
  ProposalWithSources,
  ProposalWithSourcesList,
  ReviewPhase,
} from '@op/common/client';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';
import { useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import type { ProposalExportScope } from './proposals/proposalExportScope';
import type {
  ExportProposalsRunInput,
  ExportProposalsRunState,
} from './useExportProposalsRun';

export type ProposalExportFormat = 'csv' | 'pdf';

interface PrintProposalsRun {
  run: ExportProposalsRunState;
  proposals: ProposalWithSources[] | null;
  reviewPhases: ReviewPhase[];
  handlePrintReady: () => void;
  handlePrintError: (error: unknown) => void;
}

export const PDF_EXPORT_MAX_PROPOSALS = 100;

export function usePrintProposalsRun({
  processInstanceId,
  scope,
  includeSources,
  includeReviews,
  isOverLimit,
}: {
  processInstanceId: string;
  scope: ExportProposalsRunInput['scope'];
  includeSources?: boolean;
  includeReviews?: boolean;
  isOverLimit: boolean;
}): PrintProposalsRun {
  const t = useTranslations();
  const utils = trpc.useUtils();
  const [isPrinting, setIsPrinting] = useState(false);
  const [printedList, setPrintedList] =
    useState<ProposalWithSourcesList | null>(null);

  const finishPrint = () => {
    setPrintedList(null);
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

      setPrintedList(page);
    } catch (error) {
      logger.error('Failed to load proposals to print', { error });
      toast.error(t('decisions.proposals.exportPrintError'));
      setIsPrinting(false);
    }
  };

  const handlePrintReady = () => {
    // Not all browsers block on `print()`, so clean up on `afterprint`.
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

  return {
    run,
    proposals: printedList?.items ?? null,
    reviewPhases: printedList?.reviewPhases ?? [],
    handlePrintReady,
    handlePrintError,
  };
}

/** An unknown count is not over the limit; the server's page then decides. */
export function isOverPdfExportLimit({
  proposalScope,
  proposalCount,
}: {
  proposalScope: ProposalExportScope;
  proposalCount?: number;
}): boolean {
  const scopeCount =
    proposalScope.choice === 'selected'
      ? proposalScope.pickedIds.size
      : proposalCount;

  return scopeCount != null && scopeCount > PDF_EXPORT_MAX_PROPOSALS;
}
