'use client';

import { useState } from 'react';
import { LuTriangleAlert } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ExportProposalDetailsFieldSuspense } from './ExportProposalDetailsFieldSuspense';
import { ExportProposalsDialogFlow } from './ExportProposalsDialogFlow';
import { ProposalsPrint } from './ProposalsPrint';
import {
  DEFAULT_PHASE_EXPORT_SELECTION,
  getPhaseExportInput,
} from './phaseExportSelection';
import {
  PDF_EXPORT_MAX_PROPOSALS,
  type ProposalExportFormat,
  isChoosingProposalExportFields,
  isOverPdfExportLimit,
} from './proposalExportFormat';
import {
  type ProposalExportAllScope,
  getProposalScopeInput,
} from './proposals/proposalExportScope';
import {
  isExportRunInProgress,
  useExportProposalsRun,
} from './useExportProposalsRun';
import { useIsPhaseExportEmpty } from './useIsPhaseExportEmpty';
import { usePrintProposalsRun } from './usePrintProposalsRun';

interface PhaseProposalsExportActionProps {
  processInstanceId: string;
  /** Lists the fields; also the exported phase for the `phase` scope. */
  phaseId: string;
  /** The exported proposals, unfiltered: the export ignores the list's filters. */
  proposalCount: number;
  exportScope?: ProposalExportAllScope;
}

export const PhaseProposalsExportAction = ({
  processInstanceId,
  phaseId,
  proposalCount,
  exportScope = 'phase',
}: PhaseProposalsExportActionProps) => {
  const t = useTranslations();
  const [selection, setSelection] = useState(DEFAULT_PHASE_EXPORT_SELECTION);
  const [format, setFormat] = useState<ProposalExportFormat>('csv');
  const isProcessExport = exportScope === 'process';
  // The process set leaves rejected proposals out, so its count alone decides.
  const isPhaseEmpty = useIsPhaseExportEmpty({
    processInstanceId,
    phaseId,
    isListEmpty: !isProcessExport && proposalCount === 0,
  });
  const csvRun = useExportProposalsRun({
    processInstanceId,
    input: getPhaseExportInput({ selection, phaseId, exportScope }),
  });
  const isOverPdfLimit = isOverPdfExportLimit({
    proposalScope: selection.proposalScope,
    proposalCount,
  });
  const print = usePrintProposalsRun({
    processInstanceId,
    scope: getProposalScopeInput({
      scope: selection.proposalScope,
      phaseId,
      exportScope,
    }).scope,
    isOverLimit: isOverPdfLimit,
  });
  const isPdf = format === 'pdf';
  const run = isPdf ? print.run : csvRun;

  let isEmpty = isPhaseEmpty;
  let description = t('decisions.proposals.exportPhaseDescription');
  if (isProcessExport) {
    isEmpty = proposalCount === 0;
    description = t('decisions.proposals.exportProcessDescription');
  }

  return (
    <>
      <ExportProposalsDialogFlow
        processInstanceId={processInstanceId}
        phaseId={phaseId}
        isTriggerDisabled={isEmpty}
        isTriggerCompact
        run={run}
        description={description}
        proposalCount={proposalCount}
        exportScope={exportScope}
        proposalScope={selection.proposalScope}
        onProposalScopeChange={(proposalScope) =>
          setSelection({ ...selection, proposalScope })
        }
        chosenFieldKeys={selection.chosenProposalFieldKeys}
        onChosenFieldKeysChange={(chosenProposalFieldKeys) =>
          setSelection({ ...selection, chosenProposalFieldKeys })
        }
        isChoosingFields={isChoosingProposalExportFields({
          format,
          proposalFieldsChoice: selection.proposalFieldsChoice,
        })}
        format={format}
        onFormatChange={setFormat}
        notice={isPdf && isOverPdfLimit ? <PdfExportLimitNotice /> : null}
      >
        {isPdf ? null : (
          <ExportProposalDetailsFieldSuspense
            processInstanceId={processInstanceId}
            phaseId={phaseId}
            value={selection.proposalFieldsChoice}
            onValueChange={(proposalFieldsChoice) =>
              setSelection({ ...selection, proposalFieldsChoice })
            }
            chosenKeys={selection.chosenProposalFieldKeys}
            hint={t('decisions.proposals.exportProposalFieldsHint')}
            disabled={isExportRunInProgress(run)}
          />
        )}
      </ExportProposalsDialogFlow>
      {print.proposals ? (
        <ProposalsPrint
          proposals={print.proposals}
          onReady={print.handlePrintReady}
          onError={print.handlePrintError}
        />
      ) : null}
    </>
  );
};

const PdfExportLimitNotice = () => {
  const t = useTranslations();

  return (
    <p
      className="flex items-center gap-1 text-label text-warning-muted-foreground"
      aria-live="polite"
    >
      <LuTriangleAlert aria-hidden />
      {t('decisions.proposals.exportPdfLimitNotice', {
        max: PDF_EXPORT_MAX_PROPOSALS,
      })}
    </p>
  );
};
