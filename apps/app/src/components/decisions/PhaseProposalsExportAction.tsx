'use client';

import { useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ExportProposalDetailsFieldSuspense } from './ExportProposalDetailsFieldSuspense';
import { ExportProposalsDialogFlow } from './ExportProposalsDialogFlow';
import { PdfExportLimitNotice } from './PdfExportLimitNotice';
import { ProposalsPrint } from './ProposalsPrint';
import {
  DEFAULT_PHASE_EXPORT_SELECTION,
  getPhaseExportInput,
} from './phaseExportSelection';
import { isChoosingProposalExportFields } from './proposalExportFields';
import {
  type ProposalExportAllScope,
  getProposalScopeInput,
} from './proposals/proposalExportScope';
import {
  isExportRunInProgress,
  useExportProposalsRun,
} from './useExportProposalsRun';
import { useIsPhaseExportEmpty } from './useIsPhaseExportEmpty';
import { useProposalExportFormat } from './useProposalExportFormat';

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
  const { format, setFormat, isPdf, run, isPdfOverLimit, print } =
    useProposalExportFormat({
      processInstanceId,
      csvRun,
      proposalScope: selection.proposalScope,
      scope: getProposalScopeInput({
        scope: selection.proposalScope,
        phaseId,
        exportScope,
      }).scope,
      proposalCount,
    });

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
        notice={isPdfOverLimit ? <PdfExportLimitNotice /> : null}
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
          reviewPhases={print.reviewPhases}
          onReady={print.handlePrintReady}
          onError={print.handlePrintError}
        />
      ) : null}
    </>
  );
};
