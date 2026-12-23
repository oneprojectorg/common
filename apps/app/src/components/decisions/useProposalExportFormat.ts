'use client';

import { useState } from 'react';

import type { ProposalExportScope } from './proposals/proposalExportScope';
import type {
  ExportProposalsRunInput,
  ExportProposalsRunState,
} from './useExportProposalsRun';
import {
  type ProposalExportFormat,
  isOverPdfExportLimit,
  usePrintProposalsRun,
} from './usePrintProposalsRun';

export function useProposalExportFormat({
  processInstanceId,
  csvRun,
  proposalScope,
  scope,
  includeSources,
  includeReviews,
  proposalCount,
}: {
  processInstanceId: string;
  csvRun: ExportProposalsRunState;
  proposalScope: ProposalExportScope;
  scope: ExportProposalsRunInput['scope'];
  includeSources?: boolean;
  includeReviews?: boolean;
  proposalCount?: number;
}) {
  const [format, setFormat] = useState<ProposalExportFormat>('csv');
  const isOverPdfLimit = isOverPdfExportLimit({ proposalScope, proposalCount });
  const print = usePrintProposalsRun({
    processInstanceId,
    scope,
    includeSources,
    includeReviews,
    isOverLimit: isOverPdfLimit,
  });
  const isPdf = format === 'pdf';

  return {
    format,
    setFormat,
    isPdf,
    run: isPdf ? print.run : csvRun,
    isPdfOverLimit: isPdf && isOverPdfLimit,
    print,
  };
}
