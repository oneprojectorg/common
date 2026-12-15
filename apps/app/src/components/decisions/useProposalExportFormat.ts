'use client';

import { useState } from 'react';

import {
  type ProposalExportFormat,
  isOverPdfExportLimit,
} from './proposalExportFormat';
import type { ProposalExportScope } from './proposals/proposalExportScope';
import type {
  ExportProposalsRunInput,
  ExportProposalsRunState,
} from './useExportProposalsRun';
import { usePrintProposalsRun } from './usePrintProposalsRun';

/** The format choice of an export dialog that offers a PDF next to the CSV. */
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
  /** The scope input of the CSV export, which the PDF prints too. */
  scope: ExportProposalsRunInput['scope'];
  /** The PDF prints the sources of each proposal, as the CSV holds them. */
  includeSources?: boolean;
  /** The PDF prints the reviews of each source, as the CSV holds them. */
  includeReviews?: boolean;
  /** The proposals of the `all` choice. Omit while unknown. */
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
