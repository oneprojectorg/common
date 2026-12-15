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
  proposalCount,
}: {
  processInstanceId: string;
  csvRun: ExportProposalsRunState;
  proposalScope: ProposalExportScope;
  /** The scope input of the CSV export, which the PDF prints too. */
  scope: ExportProposalsRunInput['scope'];
  /** The proposals of the `all` choice. Omit while unknown. */
  proposalCount?: number;
}) {
  const [format, setFormat] = useState<ProposalExportFormat>('csv');
  const isOverPdfLimit = isOverPdfExportLimit({ proposalScope, proposalCount });
  const print = usePrintProposalsRun({
    processInstanceId,
    scope,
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
